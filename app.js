require("dotenv").config();
const request = require("request");
const cheerio = require("cheerio");
const fs = require("fs");
const path = require("path");
const querystring = require("querystring");
const url = require("url");
const express = require("express");
const scraper = require("./services/scraper");
const { syncCurrentYear, syncCurrentAndNextYear, resyncHolidayDataBySource } = require("./services/syncHolidays");
const schedule = require("node-schedule");
const { promisify } = require("util");
const readdirAsync = promisify(fs.readdir);
const readFileAsync = promisify(fs.readFile);
const app = express();

app.use(express.static("./public"));

app.get("/api", async (req, res) => {
  const query = url.parse(req.url).query;
  const params = querystring.parse(query);
  let year;

  if (typeof params.year === "undefined") {
    year = new Date().getFullYear();
  } else {
    year = params.year;
  }
  try {
    const files = await readdirAsync(path.join(__dirname, "data"));
    const filename = files.find((file) => file.includes(year));

    const options = { 
      weekday: 'long',   // nama hari
      year: 'numeric', 
      month: 'long', 
      day: 'numeric', 
      timeZone: 'Asia/Jakarta'
    };

    if (filename) {
      const rawData = await readFileAsync(
        path.join(__dirname, "data", `${year}.json`)
      );
      let data = JSON.parse(rawData);
      data.forEach((item) => {
        if (item.keterangan.toLowerCase().includes("cuti bersama")) {
          item.is_cuti = true;
        } else {
          item.is_cuti = false;
        }
      });
      if (params.month) {
        console.log("month");
        const filterData = data
        .filter((item) => {
          const tanggal = new Date(item.tanggal);
          const monthNum = tanggal.getMonth() + 1;
          return monthNum == params.month;
        })
        .map(item =>{
          const tanggal = new Date(item.tanggal);
          // Format date as YYYY-MM-DD with zero-padding
          const year = tanggal.getFullYear();
          const month = String(tanggal.getMonth() + 1).padStart(2, '0');
          const day = String(tanggal.getDate()).padStart(2, '0');
          const formattedDate = `${year}-${month}-${day}`;
          
          return {
            holiday_date: formattedDate,
            holiday_name: item.keterangan,
            tanggal_display: tanggal.toLocaleDateString('id-ID', options),
            tanggal: item.tanggal,
            keterangan: item.keterangan,
            is_cuti: item.is_cuti
          }
        });
        res.json(filterData);
      } else {
        console.log("data dari file json");
        data = data.map(item => {
          const tanggal = new Date(item.tanggal);
          // Format date as YYYY-MM-DD with zero-padding
          const year = tanggal.getFullYear();
          const month = String(tanggal.getMonth() + 1).padStart(2, '0');
          const day = String(tanggal.getDate()).padStart(2, '0');
          const formattedDate = `${year}-${month}-${day}`;
          
          return {
            holiday_date: formattedDate,
            holiday_name: item.keterangan,
            tanggal_display: tanggal.toLocaleDateString('id-ID', options),
            tanggal: item.tanggal,
            keterangan: item.keterangan,
            is_cuti: item.is_cuti
          }
        })
        res.json(data);
      }
    } else {
      // Return empty array instead of 404 when data not found
      res.json([]);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Internal server error.",
    });
  }
});

app.get("/api/get-data", async (req, res) => {
  try {
    const data = await scraper(cheerio, request, fs, schedule); // Langsung dapatkan data JSON
    res.json({
      status: 'OK',
      message: 'Success melakukan scraping data',
      data: data // Kirim data JSON langsung
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      status: 'ERROR',
      message: 'Terjadi kesalahan saat melakukan scraping data',
    });
  }
});

app.get("/", (req, res) => {
  res.sendFile("index.html");
});

// Manual sync endpoint for testing
app.get("/api/sync-holidays", async (req, res) => {
  try {
    console.log("Manual sync triggered...");
    const results = await syncCurrentAndNextYear();
    
    const bothSuccessful = results.currentYear.success && results.nextYear.success;
    
    if (bothSuccessful) {
      res.json({
        status: "OK",
        message: "Holiday data synchronized successfully for current and next year",
        currentYear: {
          source: results.currentYear.source,
          count: results.currentYear.count,
          file: results.currentYear.file
        },
        nextYear: {
          source: results.nextYear.source,
          count: results.nextYear.count,
          file: results.nextYear.file
        }
      });
    } else {
      res.status(500).json({
        status: "PARTIAL_ERROR",
        message: "Some syncs failed",
        currentYear: results.currentYear,
        nextYear: results.nextYear
      });
    }
  } catch (error) {
    console.error("Sync error:", error);
    res.status(500).json({
      status: "ERROR",
      message: "Error during sync operation",
      error: error.message
    });
  }
});

app.get("/api/resync-holidays", async (req, res) => {
  const query = url.parse(req.url).query;
  const params = querystring.parse(query);
  const year = params.year ? Number(params.year) : new Date().getFullYear();
  const source = params.source;

  if (!Number.isInteger(year) || year < 1000) {
    return res.status(400).json({
      status: "ERROR",
      message: "Invalid year parameter"
    });
  }

  if (typeof source === "undefined") {
    return res.status(400).json({
      status: "ERROR",
      message: "Missing source parameter. Use 0 (primary), 1 (backup), or 2 (second backup)."
    });
  }

  try {
    console.log(`Manual forced sync triggered for year ${year} using source ${source}...`);
    const result = await resyncHolidayDataBySource(year, source);

    if (result.success) {
      return res.json({
        status: "OK",
        message: "Holiday data re-synchronized successfully",
        year,
        source: result.source,
        sourceIndex: result.sourceIndex,
        count: result.count,
        file: result.file
      });
    }

    return res.status(502).json({
      status: "ERROR",
      message: "Holiday data re-sync failed. Existing local data was kept.",
      year,
      source: result.source,
      sourceIndex: result.sourceIndex,
      error: result.error,
      keptExistingData: result.keptExistingData,
      file: result.file,
      count: result.count
    });
  } catch (error) {
    console.error("Forced sync error:", error);
    return res.status(500).json({
      status: "ERROR",
      message: "Error during forced sync operation",
      error: error.message
    });
  }
});

// Setup daily cron job at 2:00 AM
schedule.scheduleJob("0 2 * * *", async () => {
  console.log("[CRON] Running daily holiday sync for current and next year...");
  try {
    const results = await syncCurrentAndNextYear();
    
    if (results.currentYear.success) {
      console.log(`[CRON] ✓ Current year sync completed: ${results.currentYear.count} holidays from ${results.currentYear.source}`);
    } else {
      console.error(`[CRON] ✗ Current year sync failed: ${results.currentYear.error}`);
    }
    
    if (results.nextYear.success) {
      console.log(`[CRON] ✓ Next year sync completed: ${results.nextYear.count} holidays from ${results.nextYear.source}`);
    } else {
      console.error(`[CRON] ✗ Next year sync failed: ${results.nextYear.error}`);
    }
  } catch (error) {
    console.error("[CRON] ✗ Sync error:", error.message);
  }
});

const PORT = process.env.PORT || 3008;

app.listen(PORT, () => {
  console.log(`Website berjalan pada port ${PORT}!`);
  console.log("Daily holiday sync scheduled at 2:00 AM");
});
