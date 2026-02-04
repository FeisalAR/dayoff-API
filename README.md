# Day Off API

API to determine Indonesian public holiday dates and collective leave days (cuti bersama).

## Features

- Get Indonesian public holidays by year
- Filter holidays by specific month
- Identify collective leave days (cuti bersama)
- Support for years 2011-2026
- Indonesian date formatting
- Backward compatible field names

## Installation

1. Clone the repository:
```bash
git clone https://github.com/gerinsp/dayoff-API.git
cd dayoff-API
```

2. Install dependencies:
```bash
npm install
```

3. Verify installation:
Ensure all dependencies are installed successfully. The project requires Node.js version 24.x.

## Running the Application

### Development Mode
Run with auto-reload on file changes:
```bash
npm run dev
```

### Production Mode
Run the application:
```bash
npm run app
```

The server will start on `http://localhost:3000`

## API Usage

### Base URL
```
http://localhost:3000
```

### Endpoints

#### 1. Get Holidays by Year

**Endpoint:** `GET /api`

**Query Parameters:**
- `year` (optional): Year to fetch holidays for. Defaults to current year if not provided.
- `month` (optional): Month number (1-12) to filter holidays for a specific month.

**Examples:**

Get holidays for current year:
```bash
GET /api
```

Get holidays for 2026:
```bash
GET /api?year=2026
```

Get holidays for February 2026:
```bash
GET /api?year=2026&month=2
```

**Response Structure:**

```json
[
  {
    "holiday_date": "2026-01-01",
    "holiday_name": "Tahun Baru 2026 Masehi",
    "tanggal_display": "Kamis, 1 Januari 2026",
    "tanggal": "2026-01-1",
    "keterangan": "Tahun Baru 2026 Masehi",
    "is_cuti": false
  },
  {
    "holiday_date": "2026-01-16",
    "holiday_name": "Isra Mikraj Nabi Muhammad S.A.W.",
    "tanggal_display": "Jumat, 16 Januari 2026",
    "tanggal": "2026-01-16",
    "keterangan": "Isra Mikraj Nabi Muhammad S.A.W.",
    "is_cuti": false
  }
]
```

**Response Fields:**
- `holiday_date`: ISO formatted date (YYYY-MM-DD) - recommended for integrations
- `holiday_name`: Name/description of the holiday
- `tanggal_display`: Indonesian formatted date with day name
- `tanggal`: Original date field (for backward compatibility)
- `keterangan`: Original description field (for backward compatibility)
- `is_cuti`: Boolean indicating if it's a collective leave day

**Status Codes:**
- `200 OK`: Successful request
- `404 Not Found`: Data for requested year not available
- `500 Internal Server Error`: Server error

#### 2. Scrape New Data

**Endpoint:** `GET /api/get-data`

**Description:** Scrapes and updates holiday data from external source.

**Response:**
```json
{
  "status": "OK",
  "message": "Success melakukan scraping data",
  "data": [...]
}
```

### Example Usage with cURL

```bash
# Get all holidays for 2026
curl http://localhost:3000/api?year=2026

# Get holidays for March 2026
curl http://localhost:3000/api?year=2026&month=3

# Get holidays for current year
curl http://localhost:3000/api
```

### Example Usage with JavaScript (fetch)

```javascript
// Get holidays for 2026
fetch('http://localhost:3000/api?year=2026')
  .then(response => response.json())
  .then(data => {
    console.log('Holidays:', data);
  });

// Get February 2026 holidays
fetch('http://localhost:3000/api?year=2026&month=2')
  .then(response => response.json())
  .then(data => {
    console.log('February Holidays:', data);
  });
```

### Example Usage with Python (requests)

```python
import requests

# Get holidays for 2026
response = requests.get('http://localhost:3000/api?year=2026')
holidays = response.json()
print(holidays)

# Get March 2026 holidays
response = requests.get('http://localhost:3000/api?year=2026&month=3')
march_holidays = response.json()
print(march_holidays)
```

## Available Years

The API currently supports holiday data for the following years:
- 2011 - 2026

## Web Interface

Visit `http://localhost:3000` in your browser to access the web interface with interactive API documentation.

## Live Demo

For live API documentation and testing, visit: https://dayoffapi.vercel.app/

## Technologies Used

- **Express.js**: Web framework
- **Cheerio**: Web scraping
- **Node-Schedule**: Task scheduling
- **Request**: HTTP client

## License

ISC

## Author

Gerin Sena Pratama
