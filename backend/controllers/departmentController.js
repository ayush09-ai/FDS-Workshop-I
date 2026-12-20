const Department = require("../models/Department");
const Employee = require("../models/Employee");

const handleControllerError = (res, error) => {
    if (error.code === 11000) {
        return res.status(400).json({ message: "Department name already exists" });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ message: "Invalid ID format" });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Server error" });
};

const validateManagerExists = async (managerId) => {
    if (managerId === undefined || managerId === null || managerId === "") {
        return true;
    }
    const employee = await Employee.findById(managerId);
    return Boolean(employee);
};

const createDepartment = async (req, res) => {
    try {
        const { name, description, manager } = req.body || {};

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Department name is required" });
        }

        if (!(await validateManagerExists(manager))) {
            return res.status(400).json({ message: "Manager must be an existing employee" });
        }

        const department = await Department.create({
            name: name.trim(),
            description,
            manager: manager || null,
        });

        await department.populate("manager", "name employeeId");
        return res.status(201).json(department);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getDepartments = async (req, res) => {
    try {
        const departments = await Department.find().populate("manager", "name employeeId");
        return res.status(200).json(departments);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getDepartmentById = async (req, res) => {
    try {
        const department = await Department.findById(req.params.id).populate(
            "manager",
            "name employeeId"
        );
        if (!department) {
            return res.status(404).json({ message: "Department not found" });
        }
        return res.status(200).json(department);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const updateDepartment = async (req, res) => {
    try {
        const department = await Department.findById(req.params.id);
        if (!department) {
            return res.status(404).json({ message: "Department not found" });
        }

        const { name, description, manager } = req.body || {};

        if (manager !== undefined) {
            if (!(await validateManagerExists(manager))) {
                return res.status(400).json({ message: "Manager must be an existing employee" });
            }
            department.manager = manager || null;
        }

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                return res.status(400).json({ message: "Department name cannot be empty" });
            }
            department.name = name.trim();
        }

        if (description !== undefined) {
            department.description = description;
        }

        await department.save();
        await department.populate("manager", "name employeeId");
        return res.status(200).json(department);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const deleteDepartment = async (req, res) => {
    try {
        const department = await Department.findById(req.params.id);
        if (!department) {
            return res.status(404).json({ message: "Department not found" });
        }

        const hasEmployees = await Employee.exists({ department: req.params.id });
        if (hasEmployees) {
            return res
                .status(400)
                .json({ message: "Cannot delete department with assigned employees" });
        }

        await department.deleteOne();
        return res.status(200).json({ message: "Department deleted successfully" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getDepartmentEmployees = async (req, res) => {
    try {
        const department = await Department.findById(req.params.id);
        if (!department) {
            return res.status(404).json({ message: "Department not found" });
        }

        const employees = await Employee.find({ department: req.params.id });
        return res.status(200).json(employees);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    createDepartment,
    getDepartments,
    getDepartmentById,
    updateDepartment,
    deleteDepartment,
    getDepartmentEmployees,
};
