const mongoose = require("mongoose");
const Leave = require("../models/Leave");
const Employee = require("../models/Employee");
const Department = require("../models/Department");
const User = require("../models/User");
const { todayKey, isValidDateKey, daysBetween } = require("../utils/dateHelpers");
const { notifyUsers } = require("../utils/notify");

const LEAVE_ALLOTMENTS = {
    Casual: 12,
    Sick: 12,
    Earned: 15,
};

const LEAVE_TYPES = Object.keys(LEAVE_ALLOTMENTS);

const handleControllerError = (res, error) => {
    if (error.code === 11000) {
        return res.status(400).json({ message: "Duplicate value already exists" });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ message: "Invalid ID format" });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const parseYearParam = (year, required = false) => {
    if (year === undefined || year === "") {
        if (required) {
            return { error: "year is required" };
        }
        return { year: null };
    }
    if (!/^\d{4}$/.test(String(year))) {
        return { error: "year must be a 4-digit number" };
    }
    return { year: Number(year) };
};

const yearDateRange = (year) => ({
    $gte: `${year}-01-01`,
    $lte: `${year}-12-31`,
});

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

const applyLeave = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const { leaveType, startDate, endDate, reason } = req.body || {};

        if (!LEAVE_TYPES.includes(leaveType)) {
            return res.status(400).json({ message: "leaveType must be Casual, Sick, or Earned" });
        }

        if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
            return res
                .status(400)
                .json({ message: "startDate and endDate must be valid YYYY-MM-DD dates" });
        }

        if (startDate > endDate) {
            return res.status(400).json({ message: "startDate must not be after endDate" });
        }

        if (startDate < todayKey()) {
            return res.status(400).json({ message: "startDate cannot be in the past" });
        }

        if (startDate.slice(0, 4) !== endDate.slice(0, 4)) {
            return res
                .status(400)
                .json({ message: "startDate and endDate must be in the same calendar year" });
        }

        if (typeof reason !== "string" || !reason.trim()) {
            return res.status(400).json({ message: "reason is required" });
        }

        const overlapping = await Leave.findOne({
            employee: ownEmployee._id,
            status: { $in: ["Pending", "Approved"] },
            startDate: { $lte: endDate },
            endDate: { $gte: startDate },
        });
        if (overlapping) {
            return res.status(400).json({
                message: "Leave dates overlap with an existing Pending or Approved leave",
            });
        }

        const days = daysBetween(startDate, endDate);
        const year = Number(startDate.slice(0, 4));
        const existingLeaves = await Leave.find({
            employee: ownEmployee._id,
            leaveType,
            status: { $in: ["Approved", "Pending"] },
            startDate: yearDateRange(year),
        })
            .select("days")
            .lean();

        const consumedDays = existingLeaves.reduce((sum, l) => sum + (Number(l.days) || 0), 0);
        const remaining = LEAVE_ALLOTMENTS[leaveType] - consumedDays;

        if (days > remaining) {
            return res.status(400).json({
                message: `Insufficient ${leaveType} leave balance`,
            });
        }

        const leave = await Leave.create({
            employee: ownEmployee._id,
            leaveType,
            startDate,
            endDate,
            days,
            reason: reason.trim(),
            status: "Pending",
        });

        res.status(201).json(leave);

        try {
            const admins = await User.find({ role: "admin", isActive: true }).select("_id").lean();
            const recipientIds = admins.map((a) => a._id);

            if (ownEmployee.department) {
                const dept = await Department.findById(ownEmployee.department)
                    .select("manager")
                    .lean();
                if (dept && dept.manager) {
                    const mgrEmp = await Employee.findById(dept.manager).select("user").lean();
                    if (
                        mgrEmp &&
                        mgrEmp.user &&
                        mgrEmp.user.toString() !== req.user._id.toString()
                    ) {
                        const mgrUser = await User.findById(mgrEmp.user).select("isActive").lean();
                        if (mgrUser && mgrUser.isActive) {
                            recipientIds.push(mgrUser._id);
                        }
                    }
                }
            }

            const message = `${ownEmployee.name} applied for ${leaveType} leave from ${startDate} to ${endDate}`;
            await notifyUsers(recipientIds, "leave_applied", message, "/leaves");
        } catch (notifyErr) {
            console.error("Notification error (leave_applied):", notifyErr.message);
        }
        return;
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getLeaveBalance = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const parsed = parseYearParam(req.query.year, false);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error });
        }

        const targetYear = parsed.year !== null ? parsed.year : Number(todayKey().slice(0, 4));

        const leaves = await Leave.find({
            employee: ownEmployee._id,
            status: { $in: ["Approved", "Pending"] },
            startDate: yearDateRange(targetYear),
        })
            .select("leaveType status days")
            .lean();

        const balance = {};
        for (const type of LEAVE_TYPES) {
            const allotted = LEAVE_ALLOTMENTS[type];
            let used = 0;
            let pending = 0;

            for (const l of leaves) {
                if (l.leaveType !== type) continue;
                if (l.status === "Approved") used += Number(l.days) || 0;
                if (l.status === "Pending") pending += Number(l.days) || 0;
            }

            balance[type] = {
                allotted,
                used,
                pending,
                remaining: allotted - used - pending,
            };
        }

        return res.status(200).json({ year: targetYear, balance });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getMyLeaves = async (req, res) => {
    try {
        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const { status, year, page = 1, limit = 10 } = req.query;
        const parsed = parseYearParam(year, false);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error });
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = { employee: ownEmployee._id };
        if (status) {
            filter.status = status;
        }
        if (parsed.year !== null) {
            filter.startDate = yearDateRange(parsed.year);
        }

        const [leaves, total] = await Promise.all([
            Leave.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
            Leave.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            leaves,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getLeaves = async (req, res) => {
    try {
        const { status, employee, department, year, page = 1, limit = 10 } = req.query;
        const parsed = parseYearParam(year, false);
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
            return res.status(200).json({ total: 0, page: pageNum, pages: 0, leaves: [] });
        }

        const filter = {};
        if (scope.employeeFilter) {
            filter.employee = scope.employeeFilter;
        }
        if (status) {
            filter.status = status;
        }
        if (parsed.year !== null) {
            filter.startDate = yearDateRange(parsed.year);
        }

        const [leaves, total] = await Promise.all([
            Leave.find(filter)
                .populate({
                    path: "employee",
                    select: "name employeeId department",
                    populate: { path: "department", select: "name" },
                })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
            Leave.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            leaves,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getLeaveById = async (req, res) => {
    try {
        const leave = await Leave.findById(req.params.id).populate({
            path: "employee",
            select: "name employeeId department",
            populate: { path: "department", select: "name" },
        });

        if (!leave) {
            return res.status(404).json({ message: "Leave not found" });
        }

        if (req.user.role === "admin") {
            return res.status(200).json(leave);
        }

        const ownEmployee = await getOwnEmployee(req.user._id);
        const isOwnLeave =
            ownEmployee &&
            leave.employee &&
            leave.employee._id.toString() === ownEmployee._id.toString();

        if (req.user.role === "employee") {
            if (!isOwnLeave) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }
            return res.status(200).json(leave);
        }

        if (req.user.role === "manager") {
            if (isOwnLeave) {
                return res.status(200).json(leave);
            }

            const leaveDeptId =
                leave.employee &&
                leave.employee.department &&
                (leave.employee.department._id || leave.employee.department);

            const isManaged =
                ownEmployee &&
                leaveDeptId &&
                (await Department.exists({ _id: leaveDeptId, manager: ownEmployee._id }));

            if (!isManaged) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }

            return res.status(200).json(leave);
        }

        return res.status(403).json({ message: "Forbidden: insufficient permissions" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const reviewLeaveStatus = async (req, res) => {
    try {
        const { status, comment } = req.body || {};

        if (!["Approved", "Rejected"].includes(status)) {
            return res.status(400).json({ message: "status must be Approved or Rejected" });
        }

        const leave = await Leave.findById(req.params.id);
        if (!leave) {
            return res.status(404).json({ message: "Leave not found" });
        }

        if (leave.status !== "Pending") {
            return res.status(400).json({ message: "Only Pending leaves can be reviewed" });
        }

        if (req.user.role === "manager") {
            const managerProfile = await getOwnEmployee(req.user._id);
            if (!managerProfile) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }

            if (leave.employee.toString() === managerProfile._id.toString()) {
                return res.status(403).json({ message: "Managers cannot review their own leave" });
            }

            const targetEmp = await Employee.findById(leave.employee).select("department").lean();
            const isManaged =
                targetEmp &&
                (await Department.exists({
                    _id: targetEmp.department,
                    manager: managerProfile._id,
                }));

            if (!isManaged) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }
        }

        if (status === "Approved") {
            const year = Number(leave.startDate.slice(0, 4));
            const otherApproved = await Leave.find({
                employee: leave.employee,
                leaveType: leave.leaveType,
                status: "Approved",
                _id: { $ne: leave._id },
                startDate: yearDateRange(year),
            })
                .select("days")
                .lean();

            const approvedDays = otherApproved.reduce((sum, l) => sum + (Number(l.days) || 0), 0);
            const available = LEAVE_ALLOTMENTS[leave.leaveType] - approvedDays;

            if (leave.days > available) {
                return res.status(400).json({
                    message: `Insufficient ${leave.leaveType} leave balance to approve`,
                });
            }
        }

        leave.status = status;
        leave.reviewedBy = req.user._id;
        leave.reviewedAt = new Date();
        leave.reviewComment = typeof comment === "string" ? comment : "";

        await leave.save();
        res.status(200).json(leave);

        try {
            const targetEmp = await Employee.findById(leave.employee).select("user").lean();
            if (targetEmp && targetEmp.user) {
                const trimmedComment = typeof comment === "string" ? comment.trim() : "";
                const message = `Your ${leave.leaveType} leave from ${leave.startDate} to ${leave.endDate} was ${status}${
                    trimmedComment ? `. Comment: ${trimmedComment}` : ""
                }`;
                await notifyUsers([targetEmp.user], "leave_reviewed", message, "/leaves");
            }
        } catch (notifyErr) {
            console.error("Notification error (leave_reviewed):", notifyErr.message);
        }
        return;
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const cancelLeave = async (req, res) => {
    try {
        const leave = await Leave.findById(req.params.id);
        if (!leave) {
            return res.status(404).json({ message: "Leave not found" });
        }

        const ownEmployee = await getOwnEmployee(req.user._id);
        if (!ownEmployee || leave.employee.toString() !== ownEmployee._id.toString()) {
            return res.status(403).json({ message: "Only the owner of the leave can cancel it" });
        }

        if (leave.status !== "Pending") {
            return res.status(400).json({ message: "Only Pending leaves can be cancelled" });
        }

        leave.status = "Cancelled";
        await leave.save();

        return res.status(200).json(leave);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    applyLeave,
    getLeaveBalance,
    getMyLeaves,
    getLeaves,
    getLeaveById,
    reviewLeaveStatus,
    cancelLeave,
};
