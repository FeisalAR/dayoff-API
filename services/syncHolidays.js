const fs = require("fs").promises;
const path = require("path");
const https = require("https");
const http = require("http");
require("dotenv").config();

// Hardcoded fallback URLs
const PRIMARY_API = process.env.HOLIDAY_API_PRIMARY || "https://hari-libur-api.vercel.app/api";
const BACKUP_API = process.env.HOLIDAY_API_BACKUP || "https://libur.deno.dev/api";
const SECOND_BACKUP_API =
  process.env.HOLIDAY_API_SECOND_BACKUP || "https://tanggalmerah.upset.dev/api/holidays";

const HOLIDAY_SOURCES = [
  { index: 0, key: "primary", label: "Primary", url: PRIMARY_API },
  { index: 1, key: "backup", label: "Backup", url: BACKUP_API },
  { index: 2, key: "second_backup", label: "Second backup", url: SECOND_BACKUP_API }
];

/**
 * Fetch data from a URL using native https/http module
 */
function fetchData(url) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith("https") ? https : http;

    protocol
      .get(url, (res) => {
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
      })
      .on("error", (err) => {
        reject(err);
      });
  });
}

/**
 * Extract holiday array from supported API response shapes
 */
function extractHolidayArray(rawData, source) {
  if (Array.isArray(rawData)) {
    return rawData;
  }

  if (rawData && Array.isArray(rawData.data)) {
    return rawData.data;
  }

  throw new Error(`${source} API returned unsupported response format`);
}

/**
 * Read last successful holiday data from local storage for a specific year
 */
async function readCachedHolidayData(year) {
  const filePath = path.join(__dirname, "..", "data", `${year}.json`);

  try {
    const rawData = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(rawData);

    if (!Array.isArray(parsed)) {
      throw new Error("Cached data is not an array");
    }

    return {
      filePath,
      data: parsed
    };
  } catch (error) {
    return null;
  }
}

async function saveHolidayData(year, holidayData) {
  const dataDir = path.join(__dirname, "..", "data");
  const filePath = path.join(dataDir, `${year}.json`);

  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(holidayData), "utf8");

  return filePath;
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

  return data
    .map((item) => {
      let tanggal;
      let keterangan;

      if (item.event_date && item.event_name) {
        tanggal = item.event_date;
        keterangan = item.event_name;
      } else if (item.date && item.name) {
        tanggal = item.date;
        keterangan = item.name;
      } else if (item.tanggal && item.keterangan) {
        tanggal = item.tanggal;
        keterangan = item.keterangan;
      } else {
        console.warn(`Unknown data format from ${source}:`, item);
        return null;
      }

      const dateParts = tanggal.split("-");
      if (dateParts.length === 3) {
        const normalizedYear = dateParts[0];
        const month = parseInt(dateParts[1], 10);
        const day = parseInt(dateParts[2], 10);
        tanggal = `${normalizedYear}-${month}-${day}`;
      }

      return {
        tanggal,
        keterangan
      };
    })
    .filter((item) => item !== null);
}

/**
 * Filter only national holidays if is_national_holiday field exists
 */
function filterNationalHolidays(data) {
  if (data.length > 0 && Object.prototype.hasOwnProperty.call(data[0], "is_national_holiday")) {
    return data.filter((item) => item.is_national_holiday === true);
  }

  return data;
}

async function fetchAndNormalizeFromSource(year, sourceConfig) {
  const sourceUrl = `${sourceConfig.url}?year=${year}`;
  console.log(`Fetching from ${sourceConfig.label.toLowerCase()} API: ${sourceUrl}`);

  const rawData = extractHolidayArray(await fetchData(sourceUrl), sourceConfig.label);

  if (rawData.length === 0) {
    throw new Error(`${sourceConfig.label} API returned empty data`);
  }

  const filteredData = filterNationalHolidays(rawData);

  if (filteredData.length === 0) {
    throw new Error(`${sourceConfig.label} API: No national holidays found after filtering`);
  }

  const holidayData = normalizeHolidayData(filteredData, sourceConfig.key);
  console.log(`Successfully fetched ${holidayData.length} holidays from ${sourceConfig.label.toLowerCase()} API`);

  return {
    holidayData,
    source: sourceConfig.key
  };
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
  const sourceErrors = {};

  for (const sourceConfig of HOLIDAY_SOURCES) {
    try {
      const result = await fetchAndNormalizeFromSource(year, sourceConfig);
      holidayData = result.holidayData;
      source = result.source;
      break;
    } catch (error) {
      sourceErrors[sourceConfig.key] = error.message;
      console.error(`${sourceConfig.label} API failed: ${error.message}`);
    }
  }

  if (holidayData === null) {
    const cachedHolidayData = await readCachedHolidayData(year);

    if (cachedHolidayData) {
      console.log(`Using cached holiday data from ${cachedHolidayData.filePath}`);
      return {
        success: true,
        source: "cache",
        count: cachedHolidayData.data.length,
        file: cachedHolidayData.filePath,
        fallback: true
      };
    }

    if (allowEmpty) {
      console.log(`Saving empty array for year ${year} (next year fallback)`);
      holidayData = [];
      source = "empty";
    } else {
      console.error("All APIs failed. Keeping existing data file.");
      return {
        success: false,
        error: "All API sources failed",
        primaryError: sourceErrors.primary,
        backupError: sourceErrors.backup,
        secondBackupError: sourceErrors.second_backup
      };
    }
  }

  try {
    const filePath = await saveHolidayData(year, holidayData);
    console.log(`Holiday data saved to ${filePath} (${holidayData.length} items)`);

    return {
      success: true,
      source,
      count: holidayData.length,
      file: filePath
    };
  } catch (writeError) {
    console.error(`Failed to write file: ${writeError.message}`);
    return {
      success: false,
      error: "Failed to write file",
      details: writeError.message
    };
  }
}

async function resyncHolidayDataBySource(year, sourceIndex) {
  const parsedSourceIndex = Number(sourceIndex);
  const sourceConfig = HOLIDAY_SOURCES.find((item) => item.index === parsedSourceIndex);

  if (!sourceConfig) {
    return {
      success: false,
      error: "Invalid source index. Use 0 (primary), 1 (backup), or 2 (second backup)."
    };
  }

  console.log(
    `[${new Date().toISOString()}] Starting forced holiday sync for year ${year} using source ${parsedSourceIndex}...`
  );

  try {
    const result = await fetchAndNormalizeFromSource(year, sourceConfig);
    const filePath = await saveHolidayData(year, result.holidayData);

    console.log(`Holiday data saved to ${filePath} (${result.holidayData.length} items)`);
    return {
      success: true,
      source: result.source,
      sourceIndex: parsedSourceIndex,
      count: result.holidayData.length,
      file: filePath
    };
  } catch (error) {
    console.error(`Forced sync failed for source ${parsedSourceIndex}: ${error.message}`);

    const cachedHolidayData = await readCachedHolidayData(year);

    return {
      success: false,
      source: sourceConfig.key,
      sourceIndex: parsedSourceIndex,
      error: error.message,
      keptExistingData: Boolean(cachedHolidayData),
      file: cachedHolidayData ? cachedHolidayData.filePath : null,
      count: cachedHolidayData ? cachedHolidayData.data.length : 0
    };
  }
}

/**
 * Sync current year's holiday data
 */
async function syncCurrentYear() {
  const currentYear = new Date().getFullYear();
  return syncHolidayData(currentYear, false);
}

/**
 * Sync next year's holiday data (allows empty array if no data available)
 */
async function syncNextYear() {
  const nextYear = new Date().getFullYear() + 1;
  return syncHolidayData(nextYear, true);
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
  console.log(
    `Current year: ${results.currentYear.success ? "OK" : "FAIL"} (${results.currentYear.count || 0} holidays)`
  );
  console.log(`Next year: ${results.nextYear.success ? "OK" : "FAIL"} (${results.nextYear.count || 0} holidays)`);
  console.log("=".repeat(60));

  return results;
}

module.exports = {
  resyncHolidayDataBySource,
  syncHolidayData,
  syncCurrentYear,
  syncNextYear,
  syncCurrentAndNextYear
};
