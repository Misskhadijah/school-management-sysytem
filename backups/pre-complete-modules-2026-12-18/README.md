# Hanti-Wadaag School Management System

A full-stack administration portal for Hanti-Wadaag Primary and Secondary School.

- Frontend: HTML, CSS and vanilla JavaScript
- Backend: Node.js and Express
- Database: MySQL
- Authentication: JWT and bcrypt password hashing

## Requirements

- Node.js 18 or newer
- MySQL 8 recommended

## First-time setup on Windows

1. Create the database and tables by running `database/school.sql` in MySQL Workbench.
2. Copy `.env.example` to `.env` in the project root.
3. In `.env`, set the real MySQL host, port, username, password and database. Replace `JWT_SECRET` with a long private value. The values in `.env.example` are placeholders.
4. In PowerShell, run `npm.cmd install`, then `npm.cmd start`. In Command Prompt, you can use `npm install` and `npm start`.
5. Open `http://localhost:3000`. Do not open `frontend/index.html` directly.
6. Create the first administrator with `npm.cmd run seed:admin -- admin "ChooseYourPassword123" "School Administrator"`.

## Verify the API and database

Open `http://localhost:3000/api/health`. When both services are configured, the response includes `"database":"connected"`. If the API is running but MySQL credentials or the database name are wrong, it returns a database-unavailable message. Check the terminal where `npm.cmd start` is running for the MySQL error code.

## Troubleshooting “Failed to fetch”

The frontend uses `/api` when served by Express. For VS Code Live Server on port 5500, it uses the backend at `http://localhost:3000/api`; that local origin is allowed by the backend CORS configuration. Other frontend origins can be added to `CORS_ORIGINS` in `.env` as a comma-separated list.

In PowerShell, use `npm.cmd start` if `npm` is blocked by the script execution policy. Start the backend before opening the portal. A missing `JWT_SECRET` prevents the server from starting. A MySQL `ER_ACCESS_DENIED_ERROR` means `DB_USER` or `DB_PASSWORD` in `.env` does not match a MySQL account.

## Features

- Login, logout and role-protected administration routes
- Dashboard summaries, student performance, fees, recent activity and calendar
- Student and teacher management
- Classes and subjects
- Attendance
- Exams and results
- Fees and payment records
- Search, filtering, print and report export

Management create, update and delete routes require the administrator role. The database does not currently store student or teacher profile photos, subject-specific attendance, or separate invoice records. The frontend can print a fee invoice from an existing fee record. Fee balances and statuses are not recalculated automatically when payments are entered.

Before real-world use, add audit logs, automated tests, backups, HTTPS, password reset, rate limiting and role-specific screens. Use fictional student records for development.
