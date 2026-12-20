const express = require("express");
const {
    checkIn,
    checkOut,
    getTodayAttendance,
    getMyAttendance,
    getAttendanceRecords,
    getMonthlyReport,
    manualAttendance,
} = require("../controllers/attendanceController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/today", getTodayAttendance);
router.get("/my", getMyAttendance);
router.get("/report/monthly", authorize("admin", "manager"), getMonthlyReport);
router.post("/manual", authorize("admin"), manualAttendance);
router.post("/checkin", checkIn);
router.post("/checkout", checkOut);
router.get("/", authorize("admin", "manager"), getAttendanceRecords);

module.exports = router;
