# Google Sheets Backup Sync - Configuration & Setup

This guide explains how to set up and use the Google Sheets calendar backup sync feature for the Hotel Harmony Hub.

## Overview

The Hotel Harmony Hub backend now includes **automatic Google Sheets calendar backup sync**. This feature ensures that your hotel calendar data is continuously backed up to a Google Sheet, providing resilience if the VPS goes down.

### Key Features

- **Automatic backup sync**: Calendar updates are synced to Google Sheets every 10 minutes
- **Action-triggered sync**: Backup is pushed whenever:
  - A room is created, updated, or deleted
  - A room type is created, updated, or deleted
  - A booking is created, updated, deleted, or status changes (check-in/check-out)
  - A motorbike rental is added or removed from a booking
  - A surcharge is added or removed
  - An additional room is added or removed from a booking
  - An iCal feed is synced
- **Manual trigger**: Admins can manually trigger a sync via the ICalSync page or the `/api/google-sheets/sync` endpoint

## Prerequisites

1. **Google Cloud Project**: Create one at https://console.cloud.google.com/
2. **Service Account**: Create a service account with Google Sheets and Google Drive API access
3. **Target Google Sheet**: Create or identify the Google Sheet where backups will be stored
4. **Share the sheet with the service account email**

## Step 1: Create a Service Account

1. Go to https://console.cloud.google.com/
2. Create or select a project
3. Navigate to **APIs & Services** > **Credentials**
4. Click **Create Credentials** > **Service Account**
5. Fill in the service account name (e.g., `hotel-sheets-sync`)
6. Grant it the `Viewer` role (we'll add specific permissions via sheet sharing)
7. Create a JSON key: click the service account, go to **Keys** tab, click **Add Key** > **Create new key** > **JSON**
8. Save the downloaded JSON file

## Step 2: Enable Google APIs

In the Google Cloud Console:

1. Go to **APIs & Services** > **Library**
2. Search for and enable:
   - **Google Sheets API**
   - **Google Drive API**

## Step 3: Create or Prepare Your Google Sheet

1. Create a new Google Sheet or use an existing one
2. Note its **Spreadsheet ID** (from the URL: `https://docs.google.com/spreadsheets/d/{SPREADSHEET_ID}/edit`)
3. Share the sheet with the service account email (found in the JSON key file under `client_email`)
4. Give it **Editor** access

## Step 4: Configure the Backend

1. Copy `backend/.env.example` to `backend/.env`
2. Add your Google Sheets configuration:

```env
# Google Sheets backup sync
GOOGLE_SHEETS_ID=your-spreadsheet-id-here
GOOGLE_SHEETS_SYNC_SHEET_NAME=Calendar

# Choose ONE of the following:
# Option A: Path to service account JSON file (recommended for docker/production)
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=./path/to/your-service-account-key.json

# Option B: Inline service account JSON (for environments where file access is restricted)
GOOGLE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"...","private_key":"..."}
```

## Step 5: Restart the Backend

After configuration, restart your backend server:

```bash
cd backend
npm run dev
# or
npm start
```

Check the logs for the confirmation message:

```
✅ Database connected successfully
🚀 Server running on http://localhost:3001
🔄 Google Sheets backup sync enabled (every 10 minutes)
```

## Sheet Structure

The backup sheet automatically creates or maintains these columns:

- **Booking ID**: Unique identifier for the booking
- **Room Number**: Room number associated with the booking
- **Room Type**: Type/category of the room
- **Guest Name**: Name of the guest
- **Guest Phone**: Contact phone number
- **Check-in Date**: Check-in date (YYYY-MM-DD)
- **Check-out Date**: Check-out date (YYYY-MM-DD)
- **Status**: Booking status (pending, checked_in, checked_out, cancelled, external)
- **Price**: Room price for the booking
- **Deposit**: Deposit amount
- **Total Amount**: Total amount due
- **Source**: Booking source (local or external OTA)
- **Notes**: Any additional notes
- **Booking Type**: Type of booking (main, additional, external)

The sheet includes:
- **Local room bookings** (main rooms)
- **Additional room bookings** (multi-room bookings)
- **External bookings** (from OTA iCal feeds)

## Manual Sync Triggers

### Via API

```bash
curl -X POST http://localhost:3001/api/google-sheets/sync \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json"
```

### Via Frontend UI

1. Navigate to the **ICalSync** page
2. Click the **Sync Google Sheets** button in the "Google Sheets backup sync" section

## Monitoring & Verification

### Check Backend Logs

The backend logs each automatic sync:

```
✅ Google Sheets calendar backup updated (15 rows)
```

Or if there's an error:

```
❌ Google Sheets backup sync failed: [error message]
```

### Verify the Sheet

Open your Google Sheet and check that:
1. The sheet has a header row with the column names listed above
2. Rows are populated with your current bookings
3. Dates are formatted as YYYY-MM-DD
4. The sheet is updated within ~10 minutes of creating/updating bookings

## Troubleshooting

### "Google Sheets sync not configured" error

- Verify `GOOGLE_SHEETS_ID` and service account credentials are in `.env`
- Restart the backend
- Check that the service account email has Editor access to the sheet

### "Authentication failed" error

- Ensure the service account JSON is valid
- Check that the `client_email` in the JSON has Editor access to the sheet
- Verify the JSON file path is correct if using `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`

### Sheet not updating

- Check backend logs for sync errors
- Verify the sheet is editable by the service account
- Manually trigger a sync via the API or UI to test

### Service account JSON in Docker/Cloud

For containerized deployments:
1. Mount the JSON file as a volume
2. Set `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=/path/to/mounted/key.json`
3. Or use `GOOGLE_SERVICE_ACCOUNT_KEY` with the inline JSON string

## Security Notes

- **Never commit `.env` or service account JSON files to Git**
- Use environment variables or mounted secrets in production
- Rotate service account keys periodically
- Limit sheet sharing to the specific service account email only
- Use strong Google Cloud IAM policies

## Support

For issues or feature requests related to Google Sheets sync, refer to the main README and backend documentation.
