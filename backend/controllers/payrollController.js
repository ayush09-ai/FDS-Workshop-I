const mongoose = require("mongoose");
const Payroll = require("../models/Payroll");
const Employee = require("../models/Employee");
const Department = require("../models/Department");
const { todayKey } = require("../utils/dateHelpers");
const { notifyUsers } = require("../utils/notify");

const round2 = (value) => Math.round(value * 100) / 100;

const handleControllerError = (res, error) => {
    if (error.code === 11000) {
        return res.status(400).json({ message: "Payroll already exists for this employee and month" });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ message: "Invalid ID format" });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const parseMonth = (value, required = false) => {
    if (value === undefined || value === null || value === "") {
        return required ? { error: "month is required" } : { month: null };
    }
    if (typeof value === "boolean" || !/^\d+$/.test(String(value))) {
        return { error: "month must be an integer between 1 and 12" };
    }
    const num = Number(value);
    if (!Number.isInteger(num) || num < 1 || num > 12) {
        return { error: "month must be an integer between 1 and 12" };
    }
    return { month: num };
};

const parseYear = (value, required = false) => {
    if (value === undefined || value === null || value === "") {
        return required ? { error: "year is required" } : { year: null };
    }
    if (typeof value === "boolean" || !/^\d{4}$/.test(String(value))) {
        return { error: "year must be a 4-digit integer" };
    }
    return { year: Number(value) };
};

const calculateSalaryBreakdown = (rawSalary, rawBonus = 0, rawOtherDeductions = 0) => {
    const monthlySalary = round2(Number(rawSalary));
    const basicSalary = round2(monthlySalary * 0.5);
    const hra = round2(monthlySalary * 0.2);
    const specialAllowance = round2(monthlySalary * 0.3);
    const bonus = round2(rawBonus);
    const grossEarnings = round2(basicSalary + hra + specialAllowance + bonus);
    const pf = round2(basicSalary * 0.12);
    const professionalTax = monthlySalary > 15000 ? 200 : 0;
    const otherDeductions = round2(rawOtherDeductions);
    const totalDeductions = round2(pf + professionalTax + otherDeductions);
    const netSalary = round2(grossEarnings - totalDeductions);

    return {
        monthlySalary,
        basicSalary,
        hra,
        specialAllowance,
        bonus,
        grossEarnings,
        pf,
        professionalTax,
        otherDeductions,
        totalDeductions,
        netSalary,
    };
};

const generatePayroll = async (req, res) => {
    try {
        const { month, year, employee, department, bonus, otherDeductions } = req.body || {};

        const monthResult = parseMonth(month, true);
        if (monthResult.error) {
            return res.status(400).json({ message: monthResult.error });
        }

        const yearResult = parseYear(year, true);
        if (yearResult.error) {
            return res.status(400).json({ message: yearResult.error });
        }

        const targetMonth = monthResult.month;
        const targetYear = yearResult.year;

        const today = todayKey();
        const currentYear = Number(today.slice(0, 4));
        const currentMonth = Number(today.slice(5, 7));

        if (targetYear > currentYear || (targetYear === currentYear && targetMonth > currentMonth)) {
            return res.status(400).json({ message: "Cannot generate payroll for a future month" });
        }

        if (employee && department) {
            return res
                .status(400)
                .json({ message: "employee and department cannot both be provided" });
        }

        if (bonus !== undefined || otherDeductions !== undefined) {
            if (!employee) {
                return res.status(400).json({
                    message: "bonus and otherDeductions are only allowed for a single employee",
                });
            }
            if (bonus !== undefined && (typeof bonus !== "number" || !Number.isFinite(bonus) || bonus < 0)) {
                return res.status(400).json({ message: "bonus must be a number >= 0" });
            }
            if (
                otherDeductions !== undefined &&
                (typeof otherDeductions !== "number" || !Number.isFinite(otherDeductions) || otherDeductions < 0)
            ) {
                return res.status(400).json({ message: "otherDeductions must be a number >= 0" });
            }
        }

        let targetEmployees = [];

        if (employee) {
            if (!mongoose.isValidObjectId(employee)) {
                return res.status(400).json({ message: "Invalid employee ID format" });
            }
            const emp = await Employee.findById(employee);
            if (!emp) {
                return res.status(400).json({ message: "Employee does not exist" });
            }
            if (emp.status !== "Active") {
                return res.status(400).json({ message: "Employee must be Active" });
            }
            targetEmployees = [emp];
        } else if (department) {
            if (!mongoose.isValidObjectId(department)) {
                return res.status(400).json({ message: "Invalid department ID format" });
            }
            const dept = await Department.findById(department);
            if (!dept) {
                return res.status(400).json({ message: "Department does not exist" });
            }
            targetEmployees = await Employee.find({ department, status: "Active" });
        } else {
            targetEmployees = await Employee.find({ status: "Active" });
        }

        if (targetEmployees.length === 0) {
            return res.status(200).json({
                month: targetMonth,
                year: targetYear,
                created: 0,
                skipped: 0,
            });
        }

        const existingPayrolls = await Payroll.find({
            employee: { $in: targetEmployees.map((e) => e._id) },
            month: targetMonth,
            year: targetYear,
        })
            .select("employee")
            .lean();

        const existingEmployeeIds = new Set(existingPayrolls.map((p) => p.employee.toString()));

        let created = 0;
        let skipped = 0;
        const createdUserIds = [];

        for (const emp of targetEmployees) {
            if (existingEmployeeIds.has(emp._id.toString())) {
                skipped += 1;
                continue;
            }

            const breakdown = calculateSalaryBreakdown(
                emp.salary,
                bonus !== undefined ? bonus : 0,
                otherDeductions !== undefined ? otherDeductions : 0
            );

            await Payroll.create({
                employee: emp._id,
                month: targetMonth,
                year: targetYear,
                ...breakdown,
                status: "Generated",
                generatedBy: req.user._id,
            });

            created += 1;
            if (emp.user) {
                createdUserIds.push(emp.user);
            }
        }

        res.status(200).json({
            month: targetMonth,
            year: targetYear,
            created,
            skipped,
        });

        if (createdUserIds.length > 0) {
            await notifyUsers(
                createdUserIds,
                "payroll_generated",
                `Your salary slip for ${targetMonth}/${targetYear} has been generated`,
                "/payroll"
            );
        }
        return;
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getMyPayrolls = async (req, res) => {
    try {
        const ownEmployee = await Employee.findOne({ user: req.user._id });
        if (!ownEmployee) {
            return res.status(404).json({ message: "No employee profile for this account" });
        }

        const { year, page = 1, limit = 10 } = req.query;
        const yearResult = parseYear(year, false);
        if (yearResult.error) {
            return res.status(400).json({ message: yearResult.error });
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = { employee: ownEmployee._id };
        if (yearResult.year !== null) {
            filter.year = yearResult.year;
        }

        const [payrolls, total] = await Promise.all([
            Payroll.find(filter).sort({ year: -1, month: -1 }).skip(skip).limit(limitNum),
            Payroll.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            payrolls,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getPayrolls = async (req, res) => {
    try {
        const { month, year, employee, department, status, page = 1, limit = 10 } = req.query;

        const monthResult = parseMonth(month, false);
        if (monthResult.error) {
            return res.status(400).json({ message: monthResult.error });
        }

        const yearResult = parseYear(year, false);
        if (yearResult.error) {
            return res.status(400).json({ message: yearResult.error });
        }

        if (employee && !mongoose.isValidObjectId(employee)) {
            return res.status(400).json({ message: "Invalid employee ID format" });
        }
        if (department && !mongoose.isValidObjectId(department)) {
            return res.status(400).json({ message: "Invalid department ID format" });
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = {};

        if (department) {
            const deptEmployees = await Employee.find({ department }).select("_id").lean();
            const deptEmployeeIds = deptEmployees.map((e) => e._id.toString());

            if (deptEmployeeIds.length === 0) {
                return res.status(200).json({ total: 0, page: pageNum, pages: 0, payrolls: [] });
            }

            if (employee) {
                if (!deptEmployeeIds.includes(String(employee))) {
                    return res.status(200).json({ total: 0, page: pageNum, pages: 0, payrolls: [] });
                }
                filter.employee = employee;
            } else {
                filter.employee = { $in: deptEmployeeIds };
            }
        } else if (employee) {
            filter.employee = employee;
        }

        if (monthResult.month !== null) {
            filter.month = monthResult.month;
        }
        if (yearResult.year !== null) {
            filter.year = yearResult.year;
        }
        if (status) {
            filter.status = status;
        }

        const [payrolls, total] = await Promise.all([
            Payroll.find(filter)
                .populate("employee", "name employeeId designation")
                .sort({ year: -1, month: -1 })
                .skip(skip)
                .limit(limitNum),
            Payroll.countDocuments(filter),
        ]);

        return res.status(200).json({
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            payrolls,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getPayrollSummary = async (req, res) => {
    try {
        const { month, year, department } = req.query;

        const monthResult = parseMonth(month, true);
        if (monthResult.error) {
            return res.status(400).json({ message: monthResult.error });
        }

        const yearResult = parseYear(year, true);
        if (yearResult.error) {
            return res.status(400).json({ message: yearResult.error });
        }

        if (department && !mongoose.isValidObjectId(department)) {
            return res.status(400).json({ message: "Invalid department ID format" });
        }

        const matchStage = {
            month: monthResult.month,
            year: yearResult.year,
        };

        if (department) {
            const deptEmployees = await Employee.find({ department }).select("_id").lean();
            matchStage.employee = { $in: deptEmployees.map((e) => e._id) };
        }

        const summary = await Payroll.aggregate([
            { $match: matchStage },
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
        ]);

        const row = summary[0] || {
            count: 0,
            totalGross: 0,
            totalDeductions: 0,
            totalNet: 0,
            paidCount: 0,
            generatedCount: 0,
        };

        return res.status(200).json({
            month: monthResult.month,
            year: yearResult.year,
            count: row.count,
            totalGross: round2(row.totalGross),
            totalDeductions: round2(row.totalDeductions),
            totalNet: round2(row.totalNet),
            paidCount: row.paidCount,
            generatedCount: row.generatedCount,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getPayrollById = async (req, res) => {
    try {
        const payroll = await Payroll.findById(req.params.id).populate({
            path: "employee",
            select: "name employeeId designation department",
            populate: { path: "department", select: "name" },
        });

        if (!payroll) {
            return res.status(404).json({ message: "Payroll not found" });
        }

        if (req.user.role === "admin") {
            return res.status(200).json(payroll);
        }

        const ownEmployee = await Employee.findOne({ user: req.user._id }).select("_id").lean();
        const isOwner =
            ownEmployee &&
            payroll.employee &&
            payroll.employee._id.toString() === ownEmployee._id.toString();

        if (!isOwner) {
            return res.status(403).json({ message: "Forbidden: insufficient permissions" });
        }

        return res.status(200).json(payroll);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const markPayrollPaid = async (req, res) => {
    try {
        const payroll = await Payroll.findById(req.params.id);
        if (!payroll) {
            return res.status(404).json({ message: "Payroll not found" });
        }

        if (payroll.status !== "Generated") {
            return res.status(400).json({ message: "Only a Generated payroll can be paid" });
        }

        payroll.status = "Paid";
        payroll.paidAt = new Date();
        await payroll.save();

        res.status(200).json(payroll);

        try {
            const emp = await Employee.findById(payroll.employee).select("user").lean();
            if (emp && emp.user) {
                await notifyUsers(
                    [emp.user],
                    "payroll_paid",
                    `Your salary for ${payroll.month}/${payroll.year} has been paid`,
                    "/payroll"
                );
            }
        } catch (notifyErr) {
            console.error("Notification error (payroll_paid):", notifyErr.message);
        }
        return;
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const deletePayroll = async (req, res) => {
    try {
        const payroll = await Payroll.findById(req.params.id);
        if (!payroll) {
            return res.status(404).json({ message: "Payroll not found" });
        }

        if (payroll.status !== "Generated") {
            return res.status(400).json({ message: "Paid payroll cannot be deleted" });
        }

        await payroll.deleteOne();
        return res.status(200).json({ message: "Payroll deleted successfully" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    generatePayroll,
    getMyPayrolls,
    getPayrolls,
    getPayrollSummary,
    getPayrollById,
    markPayrollPaid,
    deletePayroll,
};
