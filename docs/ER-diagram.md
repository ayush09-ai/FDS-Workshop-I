# HRMS Database ER Diagram

```mermaid
erDiagram
    User {
        ObjectId _id PK
        String name
        String email
        String password
        String role
        Boolean isActive
        Date createdAt
        Date updatedAt
    }

    Department {
        ObjectId _id PK
        String name
        String description
        ObjectId manager FK
        Date createdAt
        Date updatedAt
    }

    Employee {
        ObjectId _id PK
        String employeeId
        ObjectId user FK
        String name
        String email
        String phone
        ObjectId department FK
        String designation
        Date joiningDate
        Number salary
        String status
        Date createdAt
        Date updatedAt
    }

    Attendance {
        ObjectId _id PK
        ObjectId employee FK
        String date
        Date checkIn
        Date checkOut
        Number workingHours
        String status
        Date createdAt
        Date updatedAt
    }

    Leave {
        ObjectId _id PK
        ObjectId employee FK
        String leaveType
        String startDate
        String endDate
        Number days
        String reason
        String status
        ObjectId reviewedBy FK
        Date reviewedAt
        String reviewComment
        Date createdAt
        Date updatedAt
    }

    Payroll {
        ObjectId _id PK
        ObjectId employee FK
        Number month
        Number year
        Number monthlySalary
        Number basicSalary
        Number hra
        Number specialAllowance
        Number bonus
        Number grossEarnings
        Number pf
        Number professionalTax
        Number otherDeductions
        Number totalDeductions
        Number netSalary
        String status
        ObjectId generatedBy FK
        Date paidAt
        Date createdAt
        Date updatedAt
    }

    Notification {
        ObjectId _id PK
        ObjectId recipient FK
        String type
        String message
        String link
        Boolean isRead
        Date readAt
        Date createdAt
        Date updatedAt
    }

    User ||--o| Employee : "has profile"
    Department ||--o{ Employee : "contains"
    Employee ||--o{ Department : "manages"
    Employee ||--o{ Attendance : "logs"
    Employee ||--o{ Leave : "requests"
    Employee ||--o{ Payroll : "receives"
    User ||--o{ Leave : "reviews"
    User ||--o{ Payroll : "generates"
    User ||--o{ Notification : "receives"
```
