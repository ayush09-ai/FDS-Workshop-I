const User = require("../models/User");
const Department = require("../models/Department");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const Leave = require("../models/Leave");
const Payroll = require("../models/Payroll");
const Notification = require("../models/Notification");

const handleControllerError = (res, error) => {
    if (error.code === 11000) {
        const duplicateField = Object.keys(error.keyPattern || {})[0];
        const message = duplicateField
            ? `${duplicateField} already exists`
            : "Duplicate value already exists";
        return res.status(400).json({ message });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ message: "Invalid ID format" });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const generateEmployeeId = async () => {
    const existing = await Employee.find({ employeeId: /^EMP\d+$/ })
        .select("employeeId")
        .lean();

    let maxNum = 100;
    for (const doc of existing) {
        const num = parseInt(doc.employeeId.slice(3), 10);
        if (!Number.isNaN(num) && num > maxNum) {
            maxNum = num;
        }
    }
    return `EMP${maxNum + 1}`;
};

const populateEmployee = (query) =>
    query
        .populate("department", "name")
        .populate("user", "name email role isActive");

const createEmployee = async (req, res) => {
    let createdUser = null;

    try {
        const {
            employeeId,
            name,
            email,
            password,
            phone,
            department,
            designation,
            joiningDate,
            salary,
            role,
            status,
        } = req.body || {};

        if (
            typeof name !== "string" ||
            !name.trim() ||
            typeof email !== "string" ||
            !email.trim() ||
            typeof password !== "string" ||
            !password ||
            !department ||
            typeof designation !== "string" ||
            !designation.trim() ||
            salary === undefined ||
            salary === null ||
            salary === "" ||
            Number.isNaN(Number(salary))
        ) {
            return res.status(400).json({
                message: "name, email, password, department, designation, and salary are required",
            });
        }

        const assignedRole = role === undefined ? "employee" : role;
        if (!["employee", "manager"].includes(assignedRole)) {
            return res.status(400).json({ message: "Role must be employee or manager" });
        }

        const deptExists = await Department.findById(department);
        if (!deptExists) {
            return res.status(400).json({ message: "Department not found" });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(400).json({ message: "Email is already registered" });
        }

        const resolvedEmployeeId =
            typeof employeeId === "string" && employeeId.trim()
                ? employeeId.trim().toUpperCase()
                : await generateEmployeeId();

        createdUser = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
            role: assignedRole,
        });

        const employeeData = {
            employeeId: resolvedEmployeeId,
            user: createdUser._id,
            name: name.trim(),
            email: normalizedEmail,
            department,
            designation: designation.trim(),
            salary: Number(salary),
        };

        if (phone !== undefined && phone !== "") {
            employeeData.phone = phone;
        }
        if (joiningDate !== undefined && joiningDate !== "") {
            employeeData.joiningDate = joiningDate;
        }
        if (status !== undefined) {
            employeeData.status = status;
        }

        const employee = await Employee.create(employeeData);
        const populated = await populateEmployee(Employee.findById(employee._id));
        return res.status(201).json(populated);
    } catch (error) {
        if (createdUser) {
            try {
                await User.findByIdAndDelete(createdUser._id);
            } catch (_) {
                // Best-effort cleanup of the newly created User
            }
        }
        return handleControllerError(res, error);
    }
};

const getEmployees = async (req, res) => {
    try {
        const { search, department, status, page = 1, limit = 10 } = req.query;
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = {};
        const isManager = req.user.role === "manager";

        if (isManager) {
            const managerProfile = await Employee.findOne({ user: req.user._id }).select("_id").lean();
            if (!managerProfile) {
                return res.status(200).json({ employees: [], total: 0, page: pageNum, pages: 0 });
            }

            const managedDepartments = await Department.find({ manager: managerProfile._id })
                .select("_id")
                .lean();
            const managedDeptIds = managedDepartments.map((d) => d._id.toString());

            if (managedDeptIds.length === 0) {
                return res.status(200).json({ employees: [], total: 0, page: pageNum, pages: 0 });
            }

            if (department) {
                if (!managedDeptIds.includes(String(department))) {
                    return res.status(200).json({ employees: [], total: 0, page: pageNum, pages: 0 });
                }
                filter.department = department;
            } else {
                filter.department = { $in: managedDeptIds };
            }
        } else if (department) {
            filter.department = department;
        }

        if (status) {
            filter.status = status;
        }

        if (typeof search === "string" && search.trim()) {
            const regex = new RegExp(escapeRegex(search.trim()), "i");
            filter.$or = [
                { name: regex },
                { email: regex },
                { employeeId: regex },
                { designation: regex },
            ];
        }

        let query = populateEmployee(Employee.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(limitNum);
        if (isManager) {
            query = query.select("-salary");
        }

        const [employees, total] = await Promise.all([query, Employee.countDocuments(filter)]);

        return res.status(200).json({
            employees,
            total,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getMyProfile = async (req, res) => {
    try {
        const employee = await populateEmployee(Employee.findOne({ user: req.user._id }));
        if (!employee) {
            return res.status(404).json({ message: "Employee profile not found" });
        }
        return res.status(200).json(employee);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getEmployeeById = async (req, res) => {
    try {
        const employee = await populateEmployee(Employee.findById(req.params.id));
        if (!employee) {
            return res.status(404).json({ message: "Employee not found" });
        }

        const isOwnProfile =
            employee.user && employee.user._id.toString() === req.user._id.toString();

        if (req.user.role === "admin") {
            return res.status(200).json(employee);
        }

        if (req.user.role === "employee") {
            if (!isOwnProfile) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }
            return res.status(200).json(employee);
        }

        if (req.user.role === "manager") {
            if (isOwnProfile) {
                return res.status(200).json(employee);
            }

            const managerProfile = await Employee.findOne({ user: req.user._id }).select("_id").lean();
            const targetDeptId = employee.department && (employee.department._id || employee.department);
            const isTeamMember =
                managerProfile &&
                targetDeptId &&
                (await Department.exists({ _id: targetDeptId, manager: managerProfile._id }));

            if (!isTeamMember) {
                return res.status(403).json({ message: "Forbidden: insufficient permissions" });
            }

            const result = employee.toObject();
            delete result.salary;
            return res.status(200).json(result);
        }

        return res.status(403).json({ message: "Forbidden: insufficient permissions" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const updateEmployee = async (req, res) => {
    try {
        const {
            employeeId,
            name,
            email,
            phone,
            department,
            designation,
            joiningDate,
            salary,
            status,
            role,
        } = req.body || {};

        if (role !== undefined && !["employee", "manager"].includes(role)) {
            return res.status(400).json({ message: "Role must be employee or manager" });
        }

        const employee = await Employee.findById(req.params.id);
        if (!employee) {
            return res.status(404).json({ message: "Employee not found" });
        }

        const user = await User.findById(employee.user);
        if (!user) {
            return res.status(404).json({ message: "Associated user not found" });
        }

        if (department !== undefined) {
            const deptExists = await Department.findById(department);
            if (!deptExists) {
                return res.status(400).json({ message: "Department not found" });
            }
            employee.department = department;
        }

        if (employeeId !== undefined) employee.employeeId = employeeId;
        if (phone !== undefined) employee.phone = phone;
        if (designation !== undefined) employee.designation = designation;
        if (joiningDate !== undefined) employee.joiningDate = joiningDate;
        if (salary !== undefined) employee.salary = salary;

        if (name !== undefined) {
            employee.name = name;
            user.name = name;
        }

        if (email !== undefined) {
            employee.email = email;
            user.email = email;
        }

        if (role !== undefined) {
            user.role = role;
        }

        if (status !== undefined) {
            employee.status = status;
            user.isActive = status === "Active";
        }

        await employee.validate();
        await user.validate();

        if (user.isModified("email")) {
            const emailTaken = await User.findOne({
                email: user.email,
                _id: { $ne: user._id },
            });
            if (emailTaken) {
                return res.status(400).json({ message: "Email is already registered" });
            }
        }

        await employee.save();
        await user.save();

        const updated = await populateEmployee(Employee.findById(employee._id));
        return res.status(200).json(updated);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const deleteEmployee = async (req, res) => {
    try {
        const employee = await Employee.findById(req.params.id);
        if (!employee) {
            return res.status(404).json({ message: "Employee not found" });
        }

        await Department.updateMany({ manager: employee._id }, { $set: { manager: null } });
        await Attendance.deleteMany({ employee: employee._id });
        await Leave.deleteMany({ employee: employee._id });
        await Payroll.deleteMany({ employee: employee._id });
        await Notification.deleteMany({ recipient: employee.user });
        await User.findByIdAndDelete(employee.user);
        await employee.deleteOne();

        return res.status(200).json({ message: "Employee deleted successfully" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    createEmployee,
    getEmployees,
    getMyProfile,
    getEmployeeById,
    updateEmployee,
    deleteEmployee,
};
