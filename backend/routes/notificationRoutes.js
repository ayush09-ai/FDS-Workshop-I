const express = require("express");
const {
    getNotifications,
    getUnreadCount,
    markAllAsRead,
    markAsRead,
    deleteNotification,
} = require("../controllers/notificationController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/unread-count", getUnreadCount);
router.put("/read-all", markAllAsRead);
router.get("/", getNotifications);
router.put("/:id/read", markAsRead);
router.delete("/:id", deleteNotification);

module.exports = router;
