# School Management System

A full-stack university project using:
- Frontend: HTML5, CSS3, Vanilla JavaScript
- Backend: Node.js + Express
- Database: MySQL
- Authentication: JWT + bcrypt password hashing

## Requirements
1. Node.js LTS (18+ recommended)
2. MySQL Server (8.0 recommended)
3. Visual Studio Code (recommended)

## Setup (Windows)

### 1. Create the database
- Open MySQL Workbench.
- Open `database/school.sql`.
- Execute the complete SQL script.
- It creates the `school_management` database and all tables.

Alternatively, import `database/school.sql` using phpMyAdmin.

### 2. Configure environment variables
- In the project root, copy `.env.example` and name the copy `.env`.
- Open `.env`.
- Set `DB_USER`, `DB_PASSWORD`, and `DB_NAME`.
- Change `JWT_SECRET` to a long, private random value.
- Do not share `.env` or upload it to GitHub.

Example:
```
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=school_management
JWT_SECRET=use_a_long_random_secret_here
PORT=3000
```

### 3. Install dependencies
Open VS Code Terminal in the project root:
```
npm install
```

### 4. Create the first administrator
Choose your own password (at least 8 characters):
```
npm run seed:admin -- admin "YourStrongPassword123" "School Administrator"
```
The command creates or updates the admin account. Do not use the example password in a real deployment.

### 5. Start the application
```
npm start
```
Open:
http://localhost:3000

Sign in with the username and password you supplied in step 4.

## Features
- Login and logout
- Dashboard statistics
- Student CRUD
- Teacher CRUD
- Class CRUD
- Subject CRUD
- Attendance CRUD
- Exam CRUD
- Result CRUD
- Fee CRUD
- Payment CRUD
- Search records
- Foreign-key relationships in MySQL
- Role field and admin-only create/update/delete routes

## Notes
- All management modules are currently restricted to the administrator account. Teacher and accountant role-specific screens/permissions are a future extension.
- Attendance is unique per student per date.
- A result is unique per student per exam.
- Fee payment records are stored, but fee balances/status are not automatically recalculated yet; reconcile payments and fee status as an accounting workflow extension.
- Before real-world use, add input validation, CSRF strategy if using cookies, audit logs, automated tests, backups, HTTPS, password reset, rate limiting and role-specific permissions.
- Use fictional student data while developing and testing.
