const mongoose = require("mongoose");

const leaveSchema = new mongoose.Schema(
    {
        employee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Employee",
            required: true,
        },
        leaveType: {
            type: String,
            enum: ["Casual", "Sick", "Earned"],
            required: true,
        },
        startDate: {
            type: String,
            required: true,
            match: [/^\d{4}-\d{2}-\d{2}$/, "startDate must be in YYYY-MM-DD format"],
        },
        endDate: {
            type: String,
            required: true,
            match: [/^\d{4}-\d{2}-\d{2}$/, "endDate must be in YYYY-MM-DD format"],
        },
        days: {
            type: Number,
            required: true,
            min: 1,
        },
        reason: {
            type: String,
            required: true,
            trim: true,
        },
        status: {
            type: String,
            enum: ["Pending", "Approved", "Rejected", "Cancelled"],
            default: "Pending",
        },
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        reviewedAt: {
            type: Date,
            default: null,
        },
        reviewComment: {
            type: String,
            default: "",
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("Leave", leaveSchema);
