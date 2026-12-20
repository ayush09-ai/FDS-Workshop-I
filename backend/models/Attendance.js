const mongoose = require("mongoose");

const attendanceSchema = new mongoose.Schema(
    {
        employee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Employee",
            required: true,
        },
        date: {
            type: String,
            required: true,
            match: [/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"],
        },
        checkIn: {
            type: Date,
            required: true,
        },
        checkOut: {
            type: Date,
            default: null,
        },
        workingHours: {
            type: Number,
            default: 0,
        },
        status: {
            type: String,
            enum: ["Present", "Half Day"],
            default: "Present",
        },
    },
    {
        timestamps: true,
    }
);

attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });

module.exports = mongoose.model("Attendance", attendanceSchema);
