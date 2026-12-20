const mongoose = require("mongoose");
const Department = require("../models/Department");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const Leave = require("../models/Leave");
const Payroll = require("../models/Payroll");
const { todayKey } = require("../utils/dateHelpers");

const round2 = (value) => Math.round(value * 100) / 100;

const handleControllerError = (res, error) => {
    if (error.name === "CastError" || error.name === "ValidationError") {
        return res.status(400).json({ message: error.message || "Invalid request" });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const getLastNDates = (endDateKey, count) => {
    const [y, m, d] = endDateKey.split("-").map(Number);
    const baseMs = Date.UTC(y, m - 1, d);
    const msPerDay = 1000 * 60 * 60 * 24;
    const dates = [];
    for (let i = count - 1; i >= 0; i -= 1) {
        const dt = new Date(baseMs - i * msPerDay);
        const yy = dt.getUTCFullYear();
        const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
        const dd = String(dt.getUTCDate()).padStart(2, "0");
        dates.push(`${yy}-${mm}-${dd}`);
    }
    return dates;
};

const getLastNMonths = (endYear, endMonth, count) => {
    const months = [];
    for (let i = count - 1; i >= 0; i -= 1) {
        const totalMonths = endYear * 12 + (endMonth - 1) - i;
        const y = Math.floor(totalMonths / 12);
        const m = (totalMonths % 12) + 1;
        months.push({ month: m, year: y });
    }
    return months;
};

const parseAdminManagerQuery = (query, currentYear, currentMonth) => {
    const { department, month, year } = query;

    if (department !== undefined && department !== "" && !mongoose.isValidObjectId(department)) {
        return { error: "Invalid department ID format" };
    }

    const hasMonth = month !== undefined && month !== "";
    const hasYear = year !== undefined && year !== "";

    if (hasMonth !== hasYear) {
        return { error: "month and year must be provided together" };
    }

    let targetMonth = currentMonth;
    let targetYear = currentYear;

    if (hasMonth && hasYear) {
        if (!/^\d+$/.test(String(month))) {
            return { error: "month must be an integer between 1 and 12" };
        }
        const parsedMonth = Number(month);
        if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
            return { error: "month must be an integer between 1 and 12" };
        }

        if (!/^\d{4}$/.test(String(year))) {
            return { error: "year must be a 4-digit integer" };
        }
        const parsedYear = Number(year);

        targetMonth = parsedMonth;
        targetYear = parsedYear;
    }

    return {
        department: department !== undefined && department !== "" ? department : null,
        month: targetMonth,
        year: targetYear,
    };
};

const buildEmployeeScopeMatch = (prefix, scopeMatch) => {
    const out = {};
    for (const [k, v] of Object.entries(scopeMatch)) {
        out[`${prefix}${k}`] = v;
    }
    return out;
};

const buildEmptyAdminOrManagerResponse = ({
    role,
    today,
    last7Dates,
    last6Months,
    targetMonth,
    targetYear,
    departments = [],
}) => {
    const base = {
        role,
        employees: { total: 0, active: 0, inactive: 0 },
        departmentWise: departments.map((d) => ({
            department: { _id: d._id, name: d.name },
            count: 0,
        })),
        today: { date: today, present: 0, onLeave: 0, absent: 0 },
        pendingLeaves: 0,
        leaveByStatus: { Pending: 0, Approved: 0, Rejected: 0, Cancelled: 0 },
        attendanceTrend: last7Dates.map((date) => ({ date, present: 0 })),
    };

    if (role === "admin") {
        base.payroll = {
            month: targetMonth,
            year: targetYear,
            count: 0,
            totalGross: 0,
            totalDeductions: 0,
            totalNet: 0,
            paidCount: 0,
            generatedCount: 0,
        };
        base.payrollTrend = last6Months.map(({ month, year }) => ({
            month,
            year,
            totalNet: 0,
        }));
    }

    return base;
};

const getEmployeeDashboard = async (userId, role, today) => {
    const ownEmployee = await Employee.findOne({ user: userId }).select("_id").lean();
    if (!ownEmployee) {
        return { notFoundMessage: "No employee profile for this account" };
    }

    const currentYear = today.slice(0, 4);
    const monthPrefix = today.slice(0, 7);

    const [todayRecord, monthAgg, pendingLeaveCount, approvedDaysAgg, latestPayroll] =
        await Promise.all([
            Attendance.findOne({ employee: ownEmployee._id, date: today })
                .select("checkIn checkOut status")
                .lean(),
            Attendance.aggregate([
                {
                    $match: {
                        employee: ownEmployee._id,
                        date: { $gte: `${monthPrefix}-01`, $lte: `${monthPrefix}-31` },
                    },
                },
                {
                    $group: {
                        _id: null,
                        presentDays: {
                            $sum: { $cond: [{ $eq: ["$status", "Present"] }, 1, 0] },
                        },
                        halfDays: {
                            $sum: { $cond: [{ $eq: ["$status", "Half Day"] }, 1, 0] },
                        },
                        totalHours: { $sum: "$workingHours" },
                    },
                },
            ]),
            Leave.countDocuments({ employee: ownEmployee._id, status: "Pending" }),
            Leave.aggregate([
                {
                    $match: {
                        employee: ownEmployee._id,
                        status: "Approved",
                        startDate: { $gte: `${currentYear}-01-01`, $lte: `${currentYear}-12-31` },
                    },
                },
                {
                    $group: {
                        _id: null,
                        totalDays: { $sum: "$days" },
                    },
                },
            ]),
            Payroll.findOne({ employee: ownEmployee._id })
                .sort({ year: -1, month: -1 })
                .select("month year netSalary status")
                .lean(),
        ]);

    const monthRow = monthAgg[0] || { presentDays: 0, halfDays: 0, totalHours: 0 };
    const approvedRow = approvedDaysAgg[0] || { totalDays: 0 };

    return {
        data: {
            role,
            today: {
                date: today,
                checkedIn: Boolean(todayRecord),
                checkIn: todayRecord ? todayRecord.checkIn : null,
                checkOut: todayRecord ? todayRecord.checkOut : null,
                status: todayRecord ? todayRecord.status : null,
            },
            thisMonth: {
                presentDays: monthRow.presentDays,
                halfDays: monthRow.halfDays,
                totalHours: round2(monthRow.totalHours),
            },
            leave: {
                pending: pendingLeaveCount,
                approvedDaysThisYear: approvedRow.totalDays,
            },
            latestPayroll: latestPayroll
                ? {
                      month: latestPayroll.month,
                      year: latestPayroll.year,
                      netSalary: latestPayroll.netSalary,
                      status: latestPayroll.status,
                  }
                : null,
        },
    };
};

const getDashboard = async (req, res) => {
    try {
        const today = todayKey();
        const role = req.user.role;

        if (role === "employee") {
            const empResult = await getEmployeeDashboard(req.user._id, role, today);
            if (empResult.notFoundMessage) {
                return res.status(404).json({ message: empResult.notFoundMessage });
            }
            return res.status(200).json(empResult.data);
        }

        const currentYear = Number(today.slice(0, 4));
        const currentMonth = Number(today.slice(5, 7));

        const parsedQuery = parseAdminManagerQuery(req.query, currentYear, currentMonth);
        if (parsedQuery.error) {
            return res.status(400).json({ message: parsedQuery.error });
        }

        const { department: departmentParam, month: targetMonth, year: targetYear } = parsedQuery;
        const last7Dates = getLastNDates(today, 7);
        const last6Months = getLastNMonths(currentYear, currentMonth, 6);

        let departments = [];
        let empScopeMatch = {};

        if (role === "manager") {
            const managerProfile = await Employee.findOne({ user: req.user._id })
                .select("_id")
                .lean();
            if (!managerProfile) {
                return res.status(200).json(
                    buildEmptyAdminOrManagerResponse({
                        role,
                        today,
                        last7Dates,
                        last6Months,
                        targetMonth,
                        targetYear,
                    })
                );
            }

            const managedDepts = await Department.find({ manager: managerProfile._id })
                .select("_id name")
                .sort({ name: 1 })
                .lean();

            if (managedDepts.length === 0) {
                return res.status(200).json(
                    buildEmptyAdminOrManagerResponse({
                        role,
                        today,
                        last7Dates,
                        last6Months,
                        targetMonth,
                        targetYear,
                    })
                );
            }

            if (departmentParam) {
                const matched = managedDepts.filter(
                    (d) => d._id.toString() === String(departmentParam)
                );
                if (matched.length === 0) {
                    return res.status(200).json(
                        buildEmptyAdminOrManagerResponse({
                            role,
                            today,
                            last7Dates,
                            last6Months,
                            targetMonth,
                            targetYear,
                        })
                    );
                }
                departments = matched;
                empScopeMatch = { department: new mongoose.Types.ObjectId(departmentParam) };
            } else {
                departments = managedDepts;
                empScopeMatch = { department: { $in: managedDepts.map((d) => d._id) } };
            }
        } else {
            if (departmentParam) {
                departments = await Department.find({ _id: departmentParam })
                    .select("_id name")
                    .sort({ name: 1 })
                    .lean();
                empScopeMatch = { department: new mongoose.Types.ObjectId(departmentParam) };
            } else {
                departments = await Department.find({}).select("_id name").sort({ name: 1 }).lean();
                empScopeMatch = {};
            }
        }

        const hasScopeFilter = Object.keys(empScopeMatch).length > 0;
        const empLookupStages = hasScopeFilter
            ? [
                  {
                      $lookup: {
                          from: Employee.collection.name,
                          localField: "employee",
                          foreignField: "_id",
                          as: "empDoc",
                      },
                  },
                  { $unwind: "$empDoc" },
                  { $match: buildEmployeeScopeMatch("empDoc.", empScopeMatch) },
              ]
            : [];

        const empStatusAggPromise = Employee.aggregate([
            { $match: empScopeMatch },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]);

        const deptWiseAggPromise = Employee.aggregate([
            { $match: { ...empScopeMatch, status: "Active" } },
            { $group: { _id: "$department", count: { $sum: 1 } } },
        ]);

        const todayStatusAggPromise = Employee.aggregate([
            { $match: { ...empScopeMatch, status: "Active" } },
            {
                $lookup: {
                    from: Attendance.collection.name,
                    let: { empId: "$_id" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$employee", "$$empId"] },
                                        { $eq: ["$date", today] },
                                    ],
                                },
                            },
                        },
                        { $limit: 1 },
                    ],
                    as: "todayAtt",
                },
            },
            {
                $lookup: {
                    from: Leave.collection.name,
                    let: { empId: "$_id" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$employee", "$$empId"] },
                                        { $eq: ["$status", "Approved"] },
                                        { $lte: ["$startDate", today] },
                                        { $gte: ["$endDate", today] },
                                    ],
                                },
                            },
                        },
                        { $limit: 1 },
                    ],
                    as: "todayLeave",
                },
            },
            {
                $group: {
                    _id: null,
                    present: {
                        $sum: {
                            $cond: [{ $gt: [{ $size: "$todayAtt" }, 0] }, 1, 0],
                        },
                    },
                    onLeave: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: [{ $size: "$todayAtt" }, 0] },
                                        { $gt: [{ $size: "$todayLeave" }, 0] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
        ]);

        const leaveStatusAggPromise = Leave.aggregate([
            ...empLookupStages,
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]);

        const attendanceTrendAggPromise = Attendance.aggregate([
            { $match: { date: { $in: last7Dates } } },
            ...empLookupStages,
            { $group: { _id: "$date", present: { $sum: 1 } } },
        ]);

        const promises = [
            empStatusAggPromise,
            deptWiseAggPromise,
            todayStatusAggPromise,
            leaveStatusAggPromise,
            attendanceTrendAggPromise,
        ];

        if (role === "admin") {
            promises.push(
                Payroll.aggregate([
                    { $match: { month: targetMonth, year: targetYear } },
                    ...empLookupStages,
                    {
                        $group: {
                            _id: null,
                            count: { $sum: 1 },
                            totalGross: { $sum: "$grossEarnings" },
                            totalDeductions: { $sum: "$totalDeductions" },
                            totalNet: { $sum: "$netSalary" },
                            paidCount: {
                                $sum: { $cond: [{ $eq: ["$status", "Paid"] }, 1, 0] },
                            },
                            generatedCount: {
                                $sum: { $cond: [{ $eq: ["$status", "Generated"] }, 1, 0] },
                            },
                        },
                    },
                ]),
                Payroll.aggregate([
                    {
                        $match: {
                            $or: last6Months.map(({ month, year }) => ({ month, year })),
                        },
                    },
                    ...empLookupStages,
                    {
                        $group: {
                            _id: { year: "$year", month: "$month" },
                            totalNet: { $sum: "$netSalary" },
                        },
                    },
                ])
            );
        }

        const results = await Promise.all(promises);
        const [empStatusAgg, deptWiseAgg, todayStatusAgg, leaveStatusAgg, attendanceTrendAgg] =
            results;

        let active = 0;
        let inactive = 0;
        for (const row of empStatusAgg) {
            if (row._id === "Active") active = row.count;
            if (row._id === "Inactive") inactive = row.count;
        }
        const total = active + inactive;

        const deptCountMap = new Map(
            deptWiseAgg.map((row) => [row._id ? row._id.toString() : "", row.count])
        );
        const departmentWise = departments.map((d) => ({
            department: { _id: d._id, name: d.name },
            count: deptCountMap.get(d._id.toString()) || 0,
        }));

        const todayRow = todayStatusAgg[0] || { present: 0, onLeave: 0 };
        const present = todayRow.present;
        const onLeave = todayRow.onLeave;
        const absent = Math.max(0, active - present - onLeave);

        const leaveByStatus = {
            Pending: 0,
            Approved: 0,
            Rejected: 0,
            Cancelled: 0,
        };
        for (const row of leaveStatusAgg) {
            if (Object.prototype.hasOwnProperty.call(leaveByStatus, row._id)) {
                leaveByStatus[row._id] = row.count;
            }
        }

        const attMap = new Map(attendanceTrendAgg.map((row) => [row._id, row.present]));
        const attendanceTrend = last7Dates.map((date) => ({
            date,
            present: attMap.get(date) || 0,
        }));

        const response = {
            role,
            employees: { total, active, inactive },
            departmentWise,
            today: { date: today, present, onLeave, absent },
            pendingLeaves: leaveByStatus.Pending,
            leaveByStatus,
            attendanceTrend,
        };

        if (role === "admin") {
            const payrollAgg = results[5];
            const payrollTrendAgg = results[6];

            const pRow = payrollAgg[0] || {
                count: 0,
                totalGross: 0,
                totalDeductions: 0,
                totalNet: 0,
                paidCount: 0,
                generatedCount: 0,
            };

            response.payroll = {
                month: targetMonth,
                year: targetYear,
                count: pRow.count,
                totalGross: round2(pRow.totalGross),
                totalDeductions: round2(pRow.totalDeductions),
                totalNet: round2(pRow.totalNet),
                paidCount: pRow.paidCount,
                generatedCount: pRow.generatedCount,
            };

            const trendMap = new Map(
                payrollTrendAgg.map((row) => [
                    `${row._id.year}-${row._id.month}`,
                    round2(row.totalNet),
                ])
            );
            response.payrollTrend = last6Months.map(({ month, year }) => ({
                month,
                year,
                totalNet: trendMap.get(`${year}-${month}`) || 0,
            }));
        }

        return res.status(200).json(response);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = { getDashboard };
