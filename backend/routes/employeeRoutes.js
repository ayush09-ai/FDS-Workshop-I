const express = require("express");
const {
    createEmployee,
    getEmployees,
    getMyProfile,
    getEmployeeById,
    updateEmployee,
    deleteEmployee,
} = require("../controllers/employeeController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.post("/", authorize("admin"), createEmployee);
router.get("/", authorize("admin", "manager"), getEmployees);
router.get("/me", getMyProfile);
router.get("/:id", getEmployeeById);
router.put("/:id", authorize("admin"), updateEmployee);
router.delete("/:id", authorize("admin"), deleteEmployee);

module.exports = router;
