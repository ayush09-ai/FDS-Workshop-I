# HRMS Backend API Documentation

## Overview

- **Base URL**: `http://localhost:5000` (configurable via `PORT`)
- **Authentication**: Protected endpoints require a JWT passed in the `Authorization` header:
  ```text
  Authorization: Bearer <token>
  ```
  The JWT payload contains `{ id, role }` and expires according to `JWT_EXPIRE` (default `7d`).
- **Roles**:
  - `admin`: Full access across departments, employees, attendance, leaves, payroll, and company-wide dashboard. Does not require an `Employee` profile.
  - `manager`: Access scoped to departments where `Department.manager` equals the manager's own `Employee` profile (cannot view salaries of other employees or access payroll admin routes).
  - `employee`: Self-service access to own profile, attendance check-in/out and history, leave requests/balance, own payroll slips, and personal dashboard.
- **Common Error Format**:
  ```json
  { "message": "Description of the error" }
  ```
  All unmatched routes return `404` `{ "message": "Route not found: <METHOD> <url>" }`. Invalid JSON bodies return `400`, payloads exceeding `1mb` return `413`, `CastError`/`ValidationError`/duplicate key (`11000`) return `400`, and unexpected server errors return `500` (`"Internal server error"` in production).
- **Pagination Format**:
  ```json
  {
    "total": 25,
    "page": 1,
    "pages": 3,
    "<items>": []
  }
  ```
  Default `page` is `1` and default `limit` is `10` (capped at `100`).

## Business Rules

- **Attendance (`Asia/Kolkata` dates, `YYYY-MM-DD`)**:
  - One record per employee per day.
  - On checkout, `workingHours` is rounded to 2 decimals. If `workingHours < 4`, status is `"Half Day"`; otherwise `"Present"`.
- **Leave**:
  - Yearly allotments: `Casual` = 12, `Sick` = 12, `Earned` = 15.
  - Leave dates must be in the same calendar year, cannot start before today (`Asia/Kolkata`), and cannot overlap existing `Pending` or `Approved` leaves.
- **Payroll (`Employee.salary` = monthly gross salary, rounded to 2 decimals)**:
  - `basicSalary` = 50% of `monthlySalary`
  - `hra` = 20% of `monthlySalary`
  - `specialAllowance` = 30% of `monthlySalary`
  - `grossEarnings` = `basicSalary + hra + specialAllowance + bonus`
  - `pf` = 12% of `basicSalary`
  - `professionalTax` = `200` if `monthlySalary > 15000`, otherwise `0`
  - `totalDeductions` = `pf + professionalTax + otherDeductions`
  - `netSalary` = `grossEarnings - totalDeductions`

---

## Auth

### POST /api/auth/register

- **Access**: Public (rate-limited in production: 20 requests / 15 min by default).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | name | String | Yes | User's full name |
| body | email | String | Yes | Valid unique email address |
| body | password | String | Yes | Minimum 6 characters |

- **Success response** (`201 Created`):
  ```json
  {
    "user": {
      "id": "665f1a2b3c4d5e6f7a8b9c0d",
      "name": "Alice Smith",
      "email": "alice@example.com",
      "role": "employee",
      "isActive": true
    },
    "token": "<jwt_token>"
  }
  ```
- **Errors**:
  - `400`: Missing/invalid fields, password under 6 characters, or email already registered.
  - `429`: Rate limit exceeded in production.
  - `500`: Server error.

### POST /api/auth/login

- **Access**: Public (rate-limited in production: 20 requests / 15 min by default).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | email | String | Yes | Registered email address |
| body | password | String | Yes | Account password |

- **Success response** (`200 OK`):
  ```json
  {
    "user": {
      "id": "665f1a2b3c4d5e6f7a8b9c0d",
      "name": "Alice Smith",
      "email": "alice@example.com",
      "role": "employee",
      "isActive": true
    },
    "token": "<jwt_token>"
  }
  ```
- **Errors**:
  - `400`: Missing email or password.
  - `401`: Invalid email or password.
  - `403`: Account is deactivated (`isActive: false`).
  - `429`: Rate limit exceeded in production.
  - `500`: Server error.

### GET /api/auth/me

- **Access**: Any logged-in user (`protect`).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f1a2b3c4d5e6f7a8b9c0d",
    "name": "Alice Smith",
    "email": "alice@example.com",
    "role": "employee",
    "isActive": true
  }
  ```
- **Errors**:
  - `401`: Missing/invalid token or user not found.
  - `403`: Account is deactivated.

---

## Departments

### POST /api/departments

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | name | String | Yes | Unique department name |
| body | description | String | No | Department description |
| body | manager | ObjectId | No | Existing `Employee` ID (`null` if omitted) |

- **Success response** (`201 Created`):
  ```json
  {
    "_id": "665f20003c4d5e6f7a8b9c01",
    "name": "Engineering",
    "description": "Product engineering team",
    "manager": {
      "_id": "665f30003c4d5e6f7a8b9c02",
      "name": "Bob Jones",
      "employeeId": "EMP101"
    }
  }
  ```
- **Errors**:
  - `400`: Missing name, duplicate department name, invalid ID format, or manager is not an existing employee.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

### GET /api/departments

- **Access**: Any logged-in user.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  [
    {
      "_id": "665f20003c4d5e6f7a8b9c01",
      "name": "Engineering",
      "description": "Product engineering team",
      "manager": {
        "_id": "665f30003c4d5e6f7a8b9c02",
        "name": "Bob Jones",
        "employeeId": "EMP101"
      }
    }
  ]
  ```
- **Errors**:
  - `401`: Unauthorized.
  - `403`: Account deactivated.
  - `500`: Server error.

### GET /api/departments/:id

- **Access**: Any logged-in user.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Department ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f20003c4d5e6f7a8b9c01",
    "name": "Engineering",
    "description": "Product engineering team",
    "manager": null
  }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `404`: Department not found.
  - `500`: Server error.

### PUT /api/departments/:id

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Department ID |
| body | name | String | No | Updated non-empty department name |
| body | description | String | No | Updated description |
| body | manager | ObjectId | No | Existing `Employee` ID or `null` |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f20003c4d5e6f7a8b9c01",
    "name": "Engineering",
    "description": "Core platform engineering",
    "manager": {
      "_id": "665f30003c4d5e6f7a8b9c02",
      "name": "Bob Jones",
      "employeeId": "EMP101"
    }
  }
  ```
- **Errors**:
  - `400`: Empty name, duplicate name, invalid ID format, or manager not an existing employee.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Department not found.
  - `500`: Server error.

### DELETE /api/departments/:id

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Department ID |

- **Success response** (`200 OK`):
  ```json
  { "message": "Department deleted successfully" }
  ```
- **Errors**:
  - `400`: Invalid ID format, or department still has assigned employees.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Department not found.
  - `500`: Server error.

### GET /api/departments/:id/employees

- **Access**: `admin`, `manager`.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Department ID |

- **Success response** (`200 OK`):
  ```json
  [
    {
      "_id": "665f30003c4d5e6f7a8b9c02",
      "employeeId": "EMP101",
      "name": "Bob Jones",
      "email": "bob@example.com",
      "designation": "Engineering Manager",
      "status": "Active"
    }
  ]
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role).
  - `404`: Department not found.
  - `500`: Server error.

---

## Employees

### POST /api/employees

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | name | String | Yes | Employee name |
| body | email | String | Yes | Unique email (also used for linked `User`) |
| body | password | String | Yes | Initial login password (min 6 chars) |
| body | department | ObjectId | Yes | Existing `Department` ID |
| body | designation | String | Yes | Job title |
| body | salary | Number | Yes | Monthly gross salary (`>= 0`) |
| body | employeeId | String | No | Custom ID (auto-generates `EMP101`, `EMP102`... if omitted) |
| body | phone | String | No | 10-digit phone number |
| body | joiningDate | Date | No | Joining date (defaults to now) |
| body | role | String | No | `"employee"` (default) or `"manager"` |
| body | status | String | No | `"Active"` (default) or `"Inactive"` |

- **Success response** (`201 Created`):
  ```json
  {
    "_id": "665f30003c4d5e6f7a8b9c02",
    "employeeId": "EMP101",
    "name": "Alice Smith",
    "email": "alice@example.com",
    "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" },
    "designation": "Software Engineer",
    "salary": 50000,
    "status": "Active",
    "user": { "id": "665f1a2b3c4d5e6f7a8b9c0d", "name": "Alice Smith", "email": "alice@example.com", "role": "employee", "isActive": true }
  }
  ```
- **Errors**:
  - `400`: Missing required fields, invalid role (`admin` rejected), nonexistent department, duplicate email/employeeId, validation error, or invalid ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

### GET /api/employees

- **Access**: `admin`, `manager` (managers only see employees in departments they manage, with `salary` omitted).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | search | String | No | Case-insensitive regex on `name`, `email`, `employeeId`, `designation` |
| query | department | ObjectId | No | Filter by department ID |
| query | status | String | No | `"Active"` or `"Inactive"` |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "employees": [
      {
        "_id": "665f30003c4d5e6f7a8b9c02",
        "employeeId": "EMP101",
        "name": "Alice Smith",
        "email": "alice@example.com",
        "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" },
        "designation": "Software Engineer",
        "status": "Active"
      }
    ],
    "total": 1,
    "page": 1,
    "pages": 1
  }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role).
  - `500`: Server error.

### GET /api/employees/me

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f30003c4d5e6f7a8b9c02",
    "employeeId": "EMP101",
    "name": "Alice Smith",
    "email": "alice@example.com",
    "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" },
    "designation": "Software Engineer",
    "salary": 50000,
    "status": "Active"
  }
  ```
- **Errors**:
  - `401`: Unauthorized.
  - `404`: Employee profile not found.
  - `500`: Server error.

### GET /api/employees/:id

- **Access**: `admin` (any), `employee` (own only), `manager` (own or managed department employee, with `salary` omitted for others).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Employee ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f30003c4d5e6f7a8b9c02",
    "employeeId": "EMP101",
    "name": "Alice Smith",
    "email": "alice@example.com",
    "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" },
    "designation": "Software Engineer",
    "status": "Active"
  }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (outside user's access scope).
  - `404`: Employee not found.
  - `500`: Server error.

### PUT /api/employees/:id

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Employee ID |
| body | name | String | No | Synced to `Employee` and `User` |
| body | email | String | No | Synced to `Employee` and `User` |
| body | phone | String | No | 10-digit phone number |
| body | department | ObjectId | No | Existing `Department` ID |
| body | designation | String | No | Job title |
| body | joiningDate | Date | No | Joining date |
| body | salary | Number | No | Monthly gross salary (`>= 0`) |
| body | status | String | No | `"Active"` or `"Inactive"` (syncs `User.isActive`) |
| body | role | String | No | `"employee"` or `"manager"` (`admin` rejected with 400) |
| body | employeeId | String | No | Unique employee ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f30003c4d5e6f7a8b9c02",
    "employeeId": "EMP101",
    "name": "Alice Smith",
    "email": "alice@example.com",
    "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" },
    "designation": "Senior Engineer",
    "salary": 60000,
    "status": "Active"
  }
  ```
- **Errors**:
  - `400`: Invalid role, nonexistent department, duplicate email/employeeId, validation error, or invalid ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Employee or associated user not found.
  - `500`: Server error.

### DELETE /api/employees/:id

- **Access**: `admin` only. Clears `Department.manager` references and deletes associated `Attendance`, `Leave`, `Payroll`, `Notification`, `User`, and `Employee` records.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Employee ID |

- **Success response** (`200 OK`):
  ```json
  { "message": "Employee deleted successfully" }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Employee not found.
  - `500`: Server error.

---

## Attendance

### POST /api/attendance/checkin

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`201 Created`):
  ```json
  {
    "_id": "665f40003c4d5e6f7a8b9c03",
    "employee": "665f30003c4d5e6f7a8b9c02",
    "date": "2026-12-19",
    "checkIn": "2026-12-19T03:45:00.000Z",
    "checkOut": null,
    "workingHours": 0,
    "status": "Present"
  }
  ```
- **Errors**:
  - `400`: Already checked in today.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### POST /api/attendance/checkout

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f40003c4d5e6f7a8b9c03",
    "employee": "665f30003c4d5e6f7a8b9c02",
    "date": "2026-12-19",
    "checkIn": "2026-12-19T03:45:00.000Z",
    "checkOut": "2026-12-19T12:15:00.000Z",
    "workingHours": 8.5,
    "status": "Present"
  }
  ```
- **Errors**:
  - `400`: No check-in found for today, or already checked out today.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/attendance/today

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f40003c4d5e6f7a8b9c03",
    "employee": "665f30003c4d5e6f7a8b9c02",
    "date": "2026-12-19",
    "checkIn": "2026-12-19T03:45:00.000Z",
    "checkOut": null,
    "workingHours": 0,
    "status": "Present"
  }
  ```
  Returns `null` with `200 OK` if there is no record yet for today.
- **Errors**:
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/attendance/my

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | month | Number | No | Integer `1-12` |
| query | year | Number | No | 4-digit year |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "records": [
      {
        "_id": "665f40003c4d5e6f7a8b9c03",
        "date": "2026-12-19",
        "workingHours": 8.5,
        "status": "Present"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid `month` or `year`.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/attendance

- **Access**: `admin`, `manager` (managers restricted to their managed departments).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | employee | ObjectId | No | Filter by `Employee` ID |
| query | department | ObjectId | No | Filter by `Department` ID |
| query | from | String | No | Start date `YYYY-MM-DD` |
| query | to | String | No | End date `YYYY-MM-DD` |
| query | month | Number | No | Integer `1-12` |
| query | year | Number | No | 4-digit year |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "records": [
      {
        "_id": "665f40003c4d5e6f7a8b9c03",
        "employee": {
          "_id": "665f30003c4d5e6f7a8b9c02",
          "name": "Alice Smith",
          "employeeId": "EMP101",
          "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" }
        },
        "date": "2026-12-19",
        "workingHours": 8.5,
        "status": "Present"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid date format, `month`, `year`, or ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role).
  - `500`: Server error.

### GET /api/attendance/report/monthly

- **Access**: `admin`, `manager` (managers restricted to their managed departments).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | month | Number | Yes | Integer `1-12` |
| query | year | Number | Yes | 4-digit year |
| query | department | ObjectId | No | Filter by `Department` ID |

- **Success response** (`200 OK`):
  ```json
  {
    "month": 12,
    "year": 2026,
    "report": [
      {
        "employee": { "_id": "665f30003c4d5e6f7a8b9c02", "name": "Alice Smith", "employeeId": "EMP101" },
        "presentDays": 18,
        "halfDays": 1,
        "totalHours": 148.5
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Missing or invalid `month`, `year`, or `department` ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role).
  - `500`: Server error.

### POST /api/attendance/manual

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | employee | ObjectId | Yes | Existing `Employee` ID |
| body | date | String | Yes | Valid date in `YYYY-MM-DD` format |
| body | checkIn | Date | Yes | Check-in timestamp |
| body | checkOut | Date | No | Check-out timestamp (must be after `checkIn`) |

- **Success response** (`201 Created`):
  ```json
  {
    "_id": "665f40003c4d5e6f7a8b9c04",
    "employee": "665f30003c4d5e6f7a8b9c02",
    "date": "2026-12-18",
    "checkIn": "2026-12-18T09:00:00.000Z",
    "checkOut": "2026-12-18T17:30:00.000Z",
    "workingHours": 8.5,
    "status": "Present"
  }
  ```
- **Errors**:
  - `400`: Invalid/missing employee, invalid date, `checkOut <= checkIn`, or record already exists for employee and date.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

---

## Leaves

### POST /api/leaves

- **Access**: Any logged-in user with an `Employee` profile. Notifies active admins and the applicant's active department manager (if not the applicant).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | leaveType | String | Yes | `"Casual"`, `"Sick"`, or `"Earned"` |
| body | startDate | String | Yes | Valid `YYYY-MM-DD` (`>= todayKey()`) |
| body | endDate | String | Yes | Valid `YYYY-MM-DD` (`>= startDate`, same year as `startDate`) |
| body | reason | String | Yes | Non-empty reason |

- **Success response** (`201 Created`):
  ```json
  {
    "_id": "665f50003c4d5e6f7a8b9c05",
    "employee": "665f30003c4d5e6f7a8b9c02",
    "leaveType": "Casual",
    "startDate": "2026-12-22",
    "endDate": "2026-12-23",
    "days": 2,
    "reason": "Family event",
    "status": "Pending"
  }
  ```
- **Errors**:
  - `400`: Invalid `leaveType`, invalid dates, `startDate > endDate`, past `startDate`, cross-year dates, empty reason, overlapping `Pending`/`Approved` leave, or insufficient balance.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/leaves/balance

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | year | Number | No | 4-digit year (defaults to current year in `Asia/Kolkata`) |

- **Success response** (`200 OK`):
  ```json
  {
    "year": 2026,
    "balance": {
      "Casual": { "allotted": 12, "used": 2, "pending": 1, "remaining": 9 },
      "Sick": { "allotted": 12, "used": 0, "pending": 0, "remaining": 12 },
      "Earned": { "allotted": 15, "used": 0, "pending": 0, "remaining": 15 }
    }
  }
  ```
- **Errors**:
  - `400`: Invalid `year`.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/leaves/my

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | status | String | No | `"Pending"`, `"Approved"`, `"Rejected"`, or `"Cancelled"` |
| query | year | Number | No | 4-digit year (filters `startDate`) |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "leaves": [
      {
        "_id": "665f50003c4d5e6f7a8b9c05",
        "leaveType": "Casual",
        "startDate": "2026-12-22",
        "endDate": "2026-12-23",
        "days": 2,
        "status": "Pending"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid `year`.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/leaves

- **Access**: `admin`, `manager` (managers restricted to their managed departments).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | status | String | No | Leave status filter |
| query | employee | ObjectId | No | Filter by `Employee` ID |
| query | department | ObjectId | No | Filter by `Department` ID |
| query | year | Number | No | 4-digit year (filters `startDate`) |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "leaves": [
      {
        "_id": "665f50003c4d5e6f7a8b9c05",
        "employee": {
          "_id": "665f30003c4d5e6f7a8b9c02",
          "name": "Alice Smith",
          "employeeId": "EMP101",
          "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" }
        },
        "leaveType": "Casual",
        "days": 2,
        "status": "Pending"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid `year`, `employee`, or `department` ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role).
  - `500`: Server error.

### GET /api/leaves/:id

- **Access**: `admin` (any), `employee` (own only), `manager` (own or managed department employee).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Leave ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f50003c4d5e6f7a8b9c05",
    "employee": {
      "_id": "665f30003c4d5e6f7a8b9c02",
      "name": "Alice Smith",
      "employeeId": "EMP101",
      "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" }
    },
    "leaveType": "Casual",
    "startDate": "2026-12-22",
    "endDate": "2026-12-23",
    "days": 2,
    "status": "Pending"
  }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (outside access scope).
  - `404`: Leave not found.
  - `500`: Server error.

### PUT /api/leaves/:id/status

- **Access**: `admin`, `manager` (managers can only review managed department employees' leaves and never their own). Notifies the employee's `User`.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Leave ID |
| body | status | String | Yes | `"Approved"` or `"Rejected"` |
| body | comment | String | No | Optional review comment |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f50003c4d5e6f7a8b9c05",
    "status": "Approved",
    "reviewedBy": "665f1a2b3c4d5e6f7a8b9c00",
    "reviewedAt": "2026-12-19T18:00:00.000Z",
    "reviewComment": "Approved"
  }
  ```
- **Errors**:
  - `400`: Invalid `status`, leave is not `Pending`, insufficient leave balance when approving, or invalid ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (employee role, manager reviewing own leave, or outside managed departments).
  - `404`: Leave not found.
  - `500`: Server error.

### PUT /api/leaves/:id/cancel

- **Access**: Owner of the leave only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Leave ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f50003c4d5e6f7a8b9c05",
    "status": "Cancelled"
  }
  ```
- **Errors**:
  - `400`: Leave is not `Pending`, or invalid ID format.
  - `401`: Unauthorized.
  - `403`: Only the owner of the leave can cancel it.
  - `404`: Leave not found.
  - `500`: Server error.

---

## Payroll

### POST /api/payroll/generate

- **Access**: `admin` only. Notifies each employee whose payroll was newly created.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| body | month | Number | Yes | Integer `1-12` (not in the future in `Asia/Kolkata`) |
| body | year | Number | Yes | 4-digit integer |
| body | employee | ObjectId | No | Single active `Employee` ID (cannot combine with `department`) |
| body | department | ObjectId | No | Existing `Department` ID (generates for its Active employees) |
| body | bonus | Number | No | Number `>= 0` (only allowed with single `employee`) |
| body | otherDeductions | Number | No | Number `>= 0` (only allowed with single `employee`) |

- **Success response** (`200 OK`):
  ```json
  {
    "month": 11,
    "year": 2026,
    "created": 12,
    "skipped": 2
  }
  ```
- **Errors**:
  - `400`: Invalid `month`/`year`, future month, both `employee` and `department` passed, `bonus`/`otherDeductions` without single `employee` or `< 0`, nonexistent department/employee, inactive single employee, or invalid ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

### GET /api/payroll/my

- **Access**: Any logged-in user with an `Employee` profile.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | year | Number | No | 4-digit year |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "payrolls": [
      {
        "_id": "665f60003c4d5e6f7a8b9c06",
        "month": 11,
        "year": 2026,
        "grossEarnings": 50000,
        "totalDeductions": 3200,
        "netSalary": 46800,
        "status": "Paid"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid `year`.
  - `401`: Unauthorized.
  - `404`: No employee profile for this account.
  - `500`: Server error.

### GET /api/payroll

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | month | Number | No | Integer `1-12` |
| query | year | Number | No | 4-digit year |
| query | employee | ObjectId | No | Filter by `Employee` ID |
| query | department | ObjectId | No | Filter by employees of `Department` ID |
| query | status | String | No | `"Generated"` or `"Paid"` |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "page": 1,
    "pages": 1,
    "payrolls": [
      {
        "_id": "665f60003c4d5e6f7a8b9c06",
        "employee": {
          "_id": "665f30003c4d5e6f7a8b9c02",
          "name": "Alice Smith",
          "employeeId": "EMP101",
          "designation": "Software Engineer"
        },
        "month": 11,
        "year": 2026,
        "netSalary": 46800,
        "status": "Paid"
      }
    ]
  }
  ```
- **Errors**:
  - `400`: Invalid `month`, `year`, `employee`, or `department` ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

### GET /api/payroll/summary

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | month | Number | Yes | Integer `1-12` |
| query | year | Number | Yes | 4-digit year |
| query | department | ObjectId | No | Filter by `Department` ID |

- **Success response** (`200 OK`):
  ```json
  {
    "month": 11,
    "year": 2026,
    "count": 10,
    "totalGross": 500000,
    "totalDeductions": 32000,
    "totalNet": 468000,
    "paidCount": 8,
    "generatedCount": 2
  }
  ```
- **Errors**:
  - `400`: Missing or invalid `month`, `year`, or `department` ID.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `500`: Server error.

### GET /api/payroll/:id

- **Access**: `admin` (any slip); `employee` and `manager` (own slip only).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Payroll ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f60003c4d5e6f7a8b9c06",
    "employee": {
      "_id": "665f30003c4d5e6f7a8b9c02",
      "name": "Alice Smith",
      "employeeId": "EMP101",
      "designation": "Software Engineer",
      "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" }
    },
    "month": 11,
    "year": 2026,
    "monthlySalary": 50000,
    "basicSalary": 25000,
    "hra": 10000,
    "specialAllowance": 15000,
    "bonus": 0,
    "grossEarnings": 50000,
    "pf": 3000,
    "professionalTax": 200,
    "otherDeductions": 0,
    "totalDeductions": 3200,
    "netSalary": 46800,
    "status": "Generated",
    "paidAt": null
  }
  ```
- **Errors**:
  - `400`: Invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin accessing another employee's slip).
  - `404`: Payroll not found.
  - `500`: Server error.

### PUT /api/payroll/:id/pay

- **Access**: `admin` only. Notifies the employee's `User`.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Payroll ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f60003c4d5e6f7a8b9c06",
    "status": "Paid",
    "paidAt": "2026-12-19T18:30:00.000Z"
  }
  ```
- **Errors**:
  - `400`: Payroll is not in `"Generated"` status, or invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Payroll not found.
  - `500`: Server error.

### DELETE /api/payroll/:id

- **Access**: `admin` only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Payroll ID |

- **Success response** (`200 OK`):
  ```json
  { "message": "Payroll deleted successfully" }
  ```
- **Errors**:
  - `400`: Paid payroll cannot be deleted, or invalid ID format.
  - `401`: Unauthorized.
  - `403`: Forbidden (non-admin).
  - `404`: Payroll not found.
  - `500`: Server error.

---

## Dashboard

### GET /api/dashboard

- **Access**: Any logged-in user (response structure depends on `req.user.role`).
- **Request** (used by `admin` and `manager`; ignored for `employee`):

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | department | ObjectId | No | Filter by `Department` ID |
| query | month | Number | No | Integer `1-12` (must be paired with `year`) |
| query | year | Number | No | 4-digit integer (must be paired with `month`) |

- **Success response** (`200 OK`):
  - **Admin** (includes `payroll` and `payrollTrend`; **Manager** receives the same structure without `payroll` or `payrollTrend`, scoped to managed departments):
    ```json
    {
      "role": "admin",
      "employees": { "total": 10, "active": 9, "inactive": 1 },
      "departmentWise": [{ "department": { "_id": "665f20003c4d5e6f7a8b9c01", "name": "Engineering" }, "count": 5 }],
      "today": { "date": "2026-12-19", "present": 7, "onLeave": 1, "absent": 1 },
      "pendingLeaves": 2,
      "leaveByStatus": { "Pending": 2, "Approved": 4, "Rejected": 1, "Cancelled": 0 },
      "attendanceTrend": [{ "date": "2026-12-13", "present": 6 }],
      "payroll": { "month": 12, "year": 2026, "count": 9, "totalGross": 450000, "totalDeductions": 28800, "totalNet": 421200, "paidCount": 5, "generatedCount": 4 },
      "payrollTrend": [{ "month": 7, "year": 2026, "totalNet": 400000 }]
    }
    ```
  - **Employee**:
    ```json
    {
      "role": "employee",
      "today": { "date": "2026-12-19", "checkedIn": true, "checkIn": "2026-12-19T03:45:00.000Z", "checkOut": null, "status": "Present" },
      "thisMonth": { "presentDays": 14, "halfDays": 1, "totalHours": 116.5 },
      "leave": { "pending": 1, "approvedDaysThisYear": 3 },
      "latestPayroll": { "month": 11, "year": 2026, "netSalary": 46800, "status": "Paid" }
    }
    ```
- **Errors**:
  - `400`: Only one of `month`/`year` provided, invalid `month`/`year`, or invalid `department` ID.
  - `401`: Unauthorized.
  - `404`: Employee role user has no `Employee` profile.
  - `500`: Server error.

---

## Notifications

### GET /api/notifications

- **Access**: Any logged-in user (returns own notifications only).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| query | unread | String | No | `"true"` returns only unread notifications |
| query | page | Number | No | Page number (default `1`) |
| query | limit | Number | No | Items per page (default `10`, max `100`) |

- **Success response** (`200 OK`):
  ```json
  {
    "total": 1,
    "unreadCount": 3,
    "page": 1,
    "pages": 1,
    "notifications": [
      {
        "_id": "665f70003c4d5e6f7a8b9c07",
        "recipient": "665f1a2b3c4d5e6f7a8b9c0d",
        "type": "leave_reviewed",
        "message": "Your Casual leave from 2026-12-22 to 2026-12-23 was Approved",
        "link": "/leaves",
        "isRead": false,
        "readAt": null
      }
    ]
  }
  ```
- **Errors**:
  - `401`: Unauthorized.
  - `500`: Server error.

### GET /api/notifications/unread-count

- **Access**: Any logged-in user.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  { "unreadCount": 3 }
  ```
- **Errors**:
  - `401`: Unauthorized.
  - `500`: Server error.

### PUT /api/notifications/read-all

- **Access**: Any logged-in user.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| header | Authorization | String | Yes | `Bearer <token>` |

- **Success response** (`200 OK`):
  ```json
  { "modified": 3 }
  ```
- **Errors**:
  - `401`: Unauthorized.
  - `500`: Server error.

### PUT /api/notifications/:id/read

- **Access**: Owner of the notification only (idempotent if already read).
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Notification ID |

- **Success response** (`200 OK`):
  ```json
  {
    "_id": "665f70003c4d5e6f7a8b9c07",
    "isRead": true,
    "readAt": "2026-12-19T18:35:00.000Z"
  }
  ```
- **Errors**:
  - `400`: Invalid notification ID format.
  - `401`: Unauthorized.
  - `404`: Notification not found (including when owned by another user).
  - `500`: Server error.

### DELETE /api/notifications/:id

- **Access**: Owner of the notification only.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| path | id | ObjectId | Yes | Notification ID |

- **Success response** (`200 OK`):
  ```json
  { "message": "Notification deleted successfully" }
  ```
- **Errors**:
  - `400`: Invalid notification ID format.
  - `401`: Unauthorized.
  - `404`: Notification not found (including when owned by another user).
  - `500`: Server error.

---

## Health

### GET /api/health

- **Access**: Public.
- **Request**:

| Location | Field | Type | Required | Description |
| --- | --- | --- | --- | --- |
| - | None | - | - | No parameters required |

- **Success response** (`200 OK`):
  ```json
  {
    "status": "ok",
    "uptime": 124.53,
    "db": "connected"
  }
  ```
  (`db` is `"connected"` when `mongoose.connection.readyState === 1`, otherwise `"disconnected"`.)
- **Errors**:
  - `500`: Server error.
