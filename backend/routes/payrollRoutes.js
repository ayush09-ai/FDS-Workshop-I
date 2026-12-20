const express = require("express");
const {
    generatePayroll,
    getMyPayrolls,
    getPayrolls,
    getPayrollSummary,
    getPayrollById,
    markPayrollPaid,
    deletePayroll,
} = require("../controllers/payrollController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.post("/generate", authorize("admin"), generatePayroll);
router.get("/my", getMyPayrolls);
router.get("/summary", authorize("admin"), getPayrollSummary);
router.get("/", authorize("admin"), getPayrolls);
router.get("/:id", getPayrollById);
router.put("/:id/pay", authorize("admin"), markPayrollPaid);
router.delete("/:id", authorize("admin"), deletePayroll);

module.exports = router;
