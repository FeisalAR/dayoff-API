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
  if (!Array.isArray(data)) {
    throw new Error("Data is not an array");
  }
  
  if (data.length === 0) {
    return [];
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
 * @param {number} year - The year to sync
 * @param {boolean} allowEmpty - If true, save empty array when all APIs fail (for next year)
 */
async function syncHolidayData(year, allowEmpty = false) {
  console.log(`[${new Date().toISOString()}] Starting holiday sync for year ${year}...`);

  let holidayData = null;
  let source = null;

  // Try primary API
  try {
    const primaryUrl = `${PRIMARY_API}?year=${year}`;
    console.log(`Fetching from primary API: ${primaryUrl}`);
    const rawData = await fetchData(primaryUrl);
    
    // Check if data is empty
    if (!Array.isArray(rawData) || rawData.length === 0) {
      throw new Error("Primary API returned empty data");
    }
    
    const filteredData = filterNationalHolidays(rawData);
    
    // Check if filtered data is empty
    if (filteredData.length === 0) {
      throw new Error("Primary API: No national holidays found after filtering");
    }
    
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
      
      // Check if data is empty
      if (!Array.isArray(rawData) || rawData.length === 0) {
        throw new Error("Backup API returned empty data");
      }
      
      // Filter national holidays for backup API as well
      const filteredData = filterNationalHolidays(rawData);
      
      // Check if filtered data is empty
      if (filteredData.length === 0) {
        throw new Error("Backup API: No national holidays found after filtering");
      }
      
      holidayData = normalizeHolidayData(filteredData, "backup");
      source = "backup";
      console.log(`✓ Successfully fetched ${holidayData.length} holidays from backup API`);
    } catch (backupError) {
      console.error(`✗ Backup API failed: ${backupError.message}`);
      
      // If allowEmpty is true, save empty array (for next year)
      if (allowEmpty) {
        console.log(`Saving empty array for year ${year} (next year fallback)`);
        holidayData = [];
        source = "empty";
      } else {
        console.error("All APIs failed. Keeping existing data file.");
        return {
          success: false,
          error: "All API sources failed",
          primaryError: primaryError.message,
          backupError: backupError.message
        };
      }
    }
  }

  // Save to file
  if (holidayData !== null) {
    try {
      const dataDir = path.join(__dirname, "..", "data");
      const filePath = path.join(dataDir, `${year}.json`);
      
      // Ensure data directory exists
      await fs.mkdir(dataDir, { recursive: true });
      
      // Write data
      await fs.writeFile(filePath, JSON.stringify(holidayData), "utf8");
      
      console.log(`✓ Holiday data saved to ${filePath} (${holidayData.length} items)`);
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
  return await syncHolidayData(currentYear, false);
}

/**
 * Sync next year's holiday data (allows empty array if no data available)
 */
async function syncNextYear() {
  const nextYear = new Date().getFullYear() + 1;
  return await syncHolidayData(nextYear, true);
}

/**
 * Sync both current and next year
 */
async function syncCurrentAndNextYear() {
  console.log("=".repeat(60));
  console.log("Starting sync for current and next year...");
  console.log("=".repeat(60));
  
  const results = {
    currentYear: await syncCurrentYear(),
    nextYear: await syncNextYear()
  };
  
  console.log("=".repeat(60));
  console.log("Sync completed!");
  console.log(`Current year: ${results.currentYear.success ? '✓' : '✗'} (${results.currentYear.count || 0} holidays)`);
  console.log(`Next year: ${results.nextYear.success ? '✓' : '✗'} (${results.nextYear.count || 0} holidays)`);
  console.log("=".repeat(60));
  
  return results;
}

module.exports = {
  syncHolidayData,
  syncCurrentYear,
  syncNextYear,
  syncCurrentAndNextYear
};
