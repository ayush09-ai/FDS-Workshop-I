const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Employee = require("../models/Employee");
const Department = require("../models/Department");

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const handleControllerError = (res, error) => {
    if (error.code === 11000) {
        return res.status(400).json({ message: "Attendance record already exists for this date" });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ message: "Invalid ID format" });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const todayKey = () => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
};

const calcHours = (checkIn, checkOut) => {
    const diffMs = new Date(checkOut).getTime() - new Date(checkIn).getTime();
    return Math.round((diffMs / (1000 * 60 * 60)) * 100) / 100;
};

const statusFromHours = (workingHours) => (workingHours < 4 ? "Half Day" : "Present");

const isValidDateKey = (value) => {
    if (typeof value !== "string" || !DATE_REGEX.test(value)) {
        return false;
    }
    const [y, m, d] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const parseMonthYear = (month, year, requireBoth = false) => {
    if (requireBoth && (month === undefined || month === "" || year === undefined || year === "")) {
        return { error: "month and year are required" };
    }

    let parsedMonth = null;
    let parsedYear = null;

    if (month !== undefined && month !== "") {
        if (!/^\d+$/.test(String(month))) {
            return { error: "month must be an integer between 1 and 12" };
        }
        parsedMonth = Number(month);
        if (parsedMonth < 1 || parsedMonth > 12) {
            return { error: "month must be between 1 and 12" };
        }
    }

    if (year !== undefined && year !== "") {
        if (!/^\d{4}$/.test(String(year))) {
            return { error: "year must be a 4-digit number" };
        }
        parsedYear = Number(year);
    }

    return { month: parsedMonth, year: parsedYear };
};

const buildMonthRange = (month, year) => {
    if (month !== null && year !== null) {
        const mm = String(month).padStart(2, "0");
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return { $gte: `${year}-${mm}-01`, $lte: `${year}-${mm}-${String(lastDay).padStart(2, "0")}` };
    }
    if (month !== null) {
        const fallbackYear = Number(todayKey().slice(0, 4));
        const mm = String(month).padStart(2, "0");
        const lastDay = new Date(Date.UTC(fallbackYear, month, 0)).getUTCDate();
        return {
            $gte: `${fallbackYear}-${mm}-01`,
            $lte: `${fallbackYear}-${mm}-${String(lastDay).padStart(2, "0")}`,
        };
    }
    if (year !== null) {
        return { $gte: `${year}-01-01`, $lte: `${year}-12-31` };
    }
    return null;
};

const getOwnEmployee = async (userId) => Employee.findOne({ user: userId });

const getScopedEmployeeFilter = async ({ role, userId, departmentParam, employeeParam }) => {
    if (departmentParam && !mongoose.isValidObjectId(departmentParam)) {
        return { errorStatus: 400, errorMessage: "Invalid department ID format" };
    }
    if (employeeParam && !mongoose.isValidObjectId(employeeParam)) {
        return { errorStatus: 400, errorMessage: "Invalid employee ID format" };
    }

    let allowedDeptIds = null;

    if (role === "manager") {
        const managerProfile = await Employee.findOne({ user: userId }).select("_id").lean();
        if (!managerProfile) {
            return { empty: true };
        }
        const managedDepartments = await Department.find({ manager: managerProfile._id })
            .select("_id")
            .lean();
        const managedDeptIds = managedDepartments.map((d) => d._id.toString());

        if (managedDeptIds.length === 0) {
            return { empty: true };
        }

        if (departmentParam) {
            if (!managedDeptIds.includes(String(departmentParam))) {
                return { empty: true };
            }
            allowedDeptIds = [departmentParam];
        } else {
            allowedDeptIds = managedDeptIds;
        }
    } else if (departmentParam) {
        allowedDeptIds = [departmentParam];
    }

    if (allowedDeptIds !== null) {
        const deptEmployees = await Employee.find({ department: { $in: allowedDeptIds } })
            .select("_id")
            .lean();
        const allowedEmpIds = deptEmployees.map((e) => e._id.toString());

        if (allowedEmpIds.length === 0) {
            return { empty: true };
        }

        if (employeeParam) {
            if (!allowedEmpIds.includes(String(employeeParam))) {
                return { empty: true };
            }
            return { employeeFilter: employeeParam };
        }

        return { employeeFilter: { $in: allowedEmpIds } };
    }

    if (employeeParam) {
        return { employeeFilter: employeeParam };
    }

    return { employeeFilter: null };
};

const checkIn = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const date = todayKey();
        const existing = await Attendance.findOne({ employee: ownEmployee._id, date });
        if (existing) {
            return res.status(400).json({ message: "Already checked in today" });
        }

        const record = await Attendance.create({
            employee: ownEmployee._id,
            date,
            checkIn: new Date(),
            status: "Present",
        });

        return res.status(201).json(record);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const checkOut = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const date = todayKey();
        const record = await Attendance.findOne({ employee: ownEmployee._id, date });
        if (!record) {
            return res.status(400).json({ message: "No check-in found for today" });
        }

        if (record.checkOut !== null) {
            return res.status(400).json({ message: "Already checked out today" });
        }

        const outTime = new Date();
        const workingHours = calcHours(record.checkIn, outTime);

        record.checkOut = outTime;
        record.workingHours = workingHours;
        record.status = statusFromHours(workingHours);
        await record.save();

        return res.status(200).json(record);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getTodayAttendance = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const record = await Attendance.findOne({
            employee: ownEmployee._id,
            date: todayKey(),
        });

        return res.status(200).json(record);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getMyAttendance = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const { month, year, page = 1, limit = 10 } = req.query;
        const parsed = parseMonthYear(month, year, false);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error });
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = { employee: ownEmployee._id };
        const dateRange = buildMonthRange(parsed.month, parsed.year);
        if (dateRange) {
            filter.date = dateRange;
        }

        const [records, total] = await Promise.all([
            Attendance.find(filter).sort({ date: -1, checkIn: -1 }).skip(skip).limit(limitNum),
            Attendance.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            records,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getAttendanceRecords = async (req, res) => {
    try {
        const { employee, department, from, to, month, year, page = 1, limit = 10 } = req.query;

        if (from !== undefined && from !== "" && !isValidDateKey(from)) {
            return res.status(400).json({ message: "from must be a valid YYYY-MM-DD date" });
        }
        if (to !== undefined && to !== "" && !isValidDateKey(to)) {
            return res.status(400).json({ message: "to must be a valid YYYY-MM-DD date" });
        }

        const parsed = parseMonthYear(month, year, false);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error });
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const scope = await getScopedEmployeeFilter({
            role: req.user.role,
            userId: req.user._id,
            departmentParam: department,
            employeeParam: employee,
        });

        if (scope.errorStatus) {
            return res.status(scope.errorStatus).json({ message: scope.errorMessage });
        }
        if (scope.empty) {
            return res.status(200).json({ total: 0, page: pageNum, pages: 0, records: [] });
        }

        const filter = {};
        if (scope.employeeFilter) {
            filter.employee = scope.employeeFilter;
        }

        const dateConditions = [];
        const monthRange = buildMonthRange(parsed.month, parsed.year);
        if (monthRange) {
            dateConditions.push({ date: monthRange });
        }
        if ((from !== undefined && from !== "") || (to !== undefined && to !== "")) {
            const range = {};
            if (from !== undefined && from !== "") range.$gte = from;
            if (to !== undefined && to !== "") range.$lte = to;
            dateConditions.push({ date: range });
        }
        if (dateConditions.length === 1) {
            filter.date = dateConditions[0].date;
        } else if (dateConditions.length > 1) {
            filter.$and = dateConditions;
        }

        const [records, total] = await Promise.all([
            Attendance.find(filter)
                .populate({
                    path: "employee",
                    select: "name employeeId department",
                    populate: { path: "department", select: "name" },
                })
                .sort({ date: -1, checkIn: -1 })
                .skip(skip)
                .limit(limitNum),
            Attendance.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            records,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getMonthlyReport = async (req, res) => {
    try {
        const { month, year, department } = req.query;
        const parsed = parseMonthYear(month, year, true);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error });
        }

        const scope = await getScopedEmployeeFilter({
            role: req.user.role,
            userId: req.user._id,
            departmentParam: department,
        });

        if (scope.errorStatus) {
            return res.status(scope.errorStatus).json({ message: scope.errorMessage });
        }
        if (scope.empty) {
            return res.status(200).json({ month: parsed.month, year: parsed.year, report: [] });
        }

        const filter = {
            date: buildMonthRange(parsed.month, parsed.year),
        };
        if (scope.employeeFilter) {
            filter.employee = scope.employeeFilter;
        }

        const records = await Attendance.find(filter)
            .populate("employee", "name employeeId")
            .lean();

        const grouped = new Map();
        for (const rec of records) {
            if (!rec.employee) continue;
            const empId = rec.employee._id.toString();
            if (!grouped.has(empId)) {
                grouped.set(empId, {
                    employee: {
                        _id: rec.employee._id,
                        name: rec.employee.name,
                        employeeId: rec.employee.employeeId,
                    },
                    presentDays: 0,
                    halfDays: 0,
                    totalHours: 0,
                });
            }
            const entry = grouped.get(empId);
            if (rec.status === "Half Day") {
                entry.halfDays += 1;
            } else {
                entry.presentDays += 1;
            }
            entry.totalHours += Number(rec.workingHours) || 0;
        }

        const report = Array.from(grouped.values()).map((entry) => ({
            ...entry,
            totalHours: Math.round(entry.totalHours * 100) / 100,
        }));

        return res.status(200).json({
            month: parsed.month,
            year: parsed.year,
            report,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const manualAttendance = async (req, res) => {
    try {
        const { employee, date, checkIn: checkInInput, checkOut: checkOutInput } = req.body || {};

        if (!employee || !mongoose.isValidObjectId(employee)) {
            return res.status(400).json({ message: "Valid employee ID is required" });
        }

        const empExists = await Employee.findById(employee);
        if (!empExists) {
            return res.status(400).json({ message: "Employee does not exist" });
        }

        if (!isValidDateKey(date)) {
            return res.status(400).json({ message: "date must be a valid YYYY-MM-DD string" });
        }

        if (!checkInInput) {
            return res.status(400).json({ message: "checkIn is required" });
        }
        const checkInDate = new Date(checkInInput);
        if (Number.isNaN(checkInDate.getTime())) {
            return res.status(400).json({ message: "checkIn must be a valid date" });
        }

        let checkOutDate = null;
        let workingHours = 0;
        let status = "Present";

        if (checkOutInput !== undefined && checkOutInput !== null && checkOutInput !== "") {
            checkOutDate = new Date(checkOutInput);
            if (Number.isNaN(checkOutDate.getTime())) {
                return res.status(400).json({ message: "checkOut must be a valid date" });
            }
            if (checkOutDate <= checkInDate) {
                return res.status(400).json({ message: "checkOut must be after checkIn" });
            }
            workingHours = calcHours(checkInDate, checkOutDate);
            status = statusFromHours(workingHours);
        }

        const existing = await Attendance.findOne({ employee, date });
        if (existing) {
            return res
                .status(400)
                .json({ message: "Attendance record already exists for this employee and date" });
        }

        const record = await Attendance.create({
            employee,
            date,
            checkIn: checkInDate,
            checkOut: checkOutDate,
            workingHours,
            status,
        });

        return res.status(201).json(record);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    checkIn,
    checkOut,
    getTodayAttendance,
    getMyAttendance,
    getAttendanceRecords,
    getMonthlyReport,
    manualAttendance,
};
