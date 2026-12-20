const express = require("express");
const {
    applyLeave,
    getLeaveBalance,
    getMyLeaves,
    getLeaves,
    getLeaveById,
    reviewLeaveStatus,
    cancelLeave,
} = require("../controllers/leaveController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/balance", getLeaveBalance);
router.get("/my", getMyLeaves);
router.post("/", applyLeave);
router.get("/", authorize("admin", "manager"), getLeaves);
router.get("/:id", getLeaveById);
router.put("/:id/status", authorize("admin", "manager"), reviewLeaveStatus);
router.put("/:id/cancel", cancelLeave);

module.exports = router;
