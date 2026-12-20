const Notification = require("../models/Notification");
const User = require("../models/User");

const notifyUsers = async (userIds, type, message, link = "") => {
    try {
        if (!Array.isArray(userIds) || userIds.length === 0) {
            return;
        }

        const uniqueIds = [];
        const seen = new Set();
        for (const id of userIds) {
            if (!id) continue;
            const key = id.toString();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            uniqueIds.push(id);
        }

        if (uniqueIds.length === 0) {
            return;
        }

        const docs = uniqueIds.map((recipient) => ({
            recipient,
            type,
            message,
            link: link || "",
        }));

        await Notification.insertMany(docs);
    } catch (error) {
        console.error("Notification error (notifyUsers):", error.message);
    }
};

const notifyAdmins = async (type, message, link = "") => {
    try {
        const admins = await User.find({ role: "admin", isActive: true }).select("_id").lean();
        if (!admins || admins.length === 0) {
            return;
        }
        await notifyUsers(
            admins.map((a) => a._id),
            type,
            message,
            link
        );
    } catch (error) {
        console.error("Notification error (notifyAdmins):", error.message);
    }
};

module.exports = {
    notifyUsers,
    notifyAdmins,
};
