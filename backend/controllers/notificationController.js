const mongoose = require("mongoose");
const Notification = require("../models/Notification");

const handleControllerError = (res, error) => {
    if (error.name === "CastError" || error.name === "ValidationError") {
        return res.status(400).json({ message: error.message || "Invalid request" });
    }
    return res.status(500).json({ message: error.message || "Server error" });
};

const getNotifications = async (req, res) => {
    try {
        const { unread, page = 1, limit = 10 } = req.query;

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const skip = (pageNum - 1) * limitNum;

        const filter = { recipient: req.user._id };
        if (unread === "true") {
            filter.isRead = false;
        }

        const [notifications, total, unreadCount] = await Promise.all([
            Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
            Notification.countDocuments(filter),
            Notification.countDocuments({ recipient: req.user._id, isRead: false }),
        ]);

        return res.status(200).json({
            total,
            unreadCount,
            page: pageNum,
            pages: Math.ceil(total / limitNum),
            notifications,
        });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const getUnreadCount = async (req, res) => {
    try {
        const unreadCount = await Notification.countDocuments({
            recipient: req.user._id,
            isRead: false,
        });
        return res.status(200).json({ unreadCount });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const markAllAsRead = async (req, res) => {
    try {
        const result = await Notification.updateMany(
            { recipient: req.user._id, isRead: false },
            { $set: { isRead: true, readAt: new Date() } }
        );
        return res.status(200).json({ modified: result.modifiedCount ?? 0 });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const markAsRead = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid notification ID format" });
        }

        const notification = await Notification.findOne({
            _id: req.params.id,
            recipient: req.user._id,
        });

        if (!notification) {
            return res.status(404).json({ message: "Notification not found" });
        }

        if (!notification.isRead) {
            notification.isRead = true;
            notification.readAt = new Date();
            await notification.save();
        }

        return res.status(200).json(notification);
    } catch (error) {
        return handleControllerError(res, error);
    }
};

const deleteNotification = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid notification ID format" });
        }

        const deleted = await Notification.findOneAndDelete({
            _id: req.params.id,
            recipient: req.user._id,
        });

        if (!deleted) {
            return res.status(404).json({ message: "Notification not found" });
        }

        return res.status(200).json({ message: "Notification deleted successfully" });
    } catch (error) {
        return handleControllerError(res, error);
    }
};

module.exports = {
    getNotifications,
    getUnreadCount,
    markAllAsRead,
    markAsRead,
    deleteNotification,
};
