const fs = require("fs").promises;
const path = require("path");
const https = require("https");
const http = require("http");
require("dotenv").config();

// Hardcoded fallback URLs
const PRIMARY_API = process.env.HOLIDAY_API_PRIMARY || "https://hari-libur-api.vercel.app/api";
const BACKUP_API = process.env.HOLIDAY_API_BACKUP || "https://libur.deno.dev/api";

/**
 * Fetch data from a URL using native https/http module
 */
function fetchData(url) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith("https") ? https : http;
    
    protocol.get(url, (res) => {
      let data = "";
      
      res.on("data", (chunk) => {
        data += chunk;
      });
      
      res.on("end", () => {
        if (res.statusCode === 200) {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed);
          } catch (err) {
            reject(new Error(`Failed to parse JSON: ${err.message}`));
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
        }
      });
    }).on("error", (err) => {
      reject(err);
    });
  });
}

/**
 * Normalize API response to internal format
 * Handles different field name variations
 */
function normalizeHolidayData(data, source) {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Invalid or empty data array");
  }

  return data.map((item) => {
    let tanggal, keterangan;

    // Primary API format: event_date, event_name
    if (item.event_date && item.event_name) {
      tanggal = item.event_date;
      keterangan = item.event_name;
    }
    // Backup API format: date, name
    else if (item.date && item.name) {
      tanggal = item.date;
      keterangan = item.name;
    }
    // Already in internal format: tanggal, keterangan
    else if (item.tanggal && item.keterangan) {
      tanggal = item.tanggal;
      keterangan = item.keterangan;
    }
    // Unknown format
    else {
      console.warn(`Unknown data format from ${source}:`, item);
      return null;
    }

    // Normalize date format to YYYY-M-D (internal format)
    // Convert YYYY-MM-DD to YYYY-M-D if needed
    const dateParts = tanggal.split("-");
    if (dateParts.length === 3) {
      const year = dateParts[0];
      const month = parseInt(dateParts[1], 10);
      const day = parseInt(dateParts[2], 10);
      tanggal = `${year}-${month}-${day}`;
    }

    return {
      tanggal,
      keterangan
    };
  }).filter(item => item !== null); // Remove any null entries
}

/**
 * Filter only national holidays if is_national_holiday field exists
 */
function filterNationalHolidays(data) {
  // If the data has is_national_holiday field, filter by it
  if (data.length > 0 && data[0].hasOwnProperty('is_national_holiday')) {
    return data.filter(item => item.is_national_holiday === true);
  }
  // Otherwise return all data
  return data;
}

/**
 * Sync holiday data for a specific year
 */
async function syncHolidayData(year) {
  console.log(`[${new Date().toISOString()}] Starting holiday sync for year ${year}...`);

  let holidayData = null;
  let source = null;

  // Try primary API
  try {
    const primaryUrl = `${PRIMARY_API}?year=${year}`;
    console.log(`Fetching from primary API: ${primaryUrl}`);
    const rawData = await fetchData(primaryUrl);
    const filteredData = filterNationalHolidays(rawData);
    holidayData = normalizeHolidayData(filteredData, "primary");
    source = "primary";
    console.log(`✓ Successfully fetched ${holidayData.length} holidays from primary API`);
  } catch (primaryError) {
    console.error(`✗ Primary API failed: ${primaryError.message}`);

    // Try backup API
    try {
      const backupUrl = `${BACKUP_API}?year=${year}`;
      console.log(`Fetching from backup API: ${backupUrl}`);
      const rawData = await fetchData(backupUrl);
      holidayData = normalizeHolidayData(rawData, "backup");
      source = "backup";
      console.log(`✓ Successfully fetched ${holidayData.length} holidays from backup API`);
    } catch (backupError) {
      console.error(`✗ Backup API failed: ${backupError.message}`);
      console.error("All APIs failed. Keeping existing data file.");
      return {
        success: false,
        error: "All API sources failed",
        primaryError: primaryError.message,
        backupError: backupError.message
      };
    }
  }

  // Save to file
  if (holidayData && holidayData.length > 0) {
    try {
      const dataDir = path.join(__dirname, "..", "data");
      const filePath = path.join(dataDir, `${year}.json`);
      
      // Ensure data directory exists
      await fs.mkdir(dataDir, { recursive: true });
      
      // Write data
      await fs.writeFile(filePath, JSON.stringify(holidayData), "utf8");
      
      console.log(`✓ Holiday data saved to ${filePath}`);
      return {
        success: true,
        source,
        count: holidayData.length,
        file: filePath
      };
    } catch (writeError) {
      console.error(`✗ Failed to write file: ${writeError.message}`);
      return {
        success: false,
        error: "Failed to write file",
        details: writeError.message
      };
    }
  }

  return {
    success: false,
    error: "No data to save"
  };
}

/**
 * Sync current year's holiday data
 */
async function syncCurrentYear() {
  const currentYear = new Date().getFullYear();
  return await syncHolidayData(currentYear);
}

module.exports = {
  syncHolidayData,
  syncCurrentYear
};
