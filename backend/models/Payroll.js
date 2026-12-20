const mongoose = require("mongoose");

const payrollSchema = new mongoose.Schema(
    {
        employee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Employee",
            required: true,
        },
        month: {
            type: Number,
            required: true,
            min: 1,
            max: 12,
        },
        year: {
            type: Number,
            required: true,
        },
        monthlySalary: {
            type: Number,
            required: true,
            min: 0,
        },
        basicSalary: {
            type: Number,
            required: true,
            min: 0,
        },
        hra: {
            type: Number,
            required: true,
            min: 0,
        },
        specialAllowance: {
            type: Number,
            required: true,
            min: 0,
        },
        bonus: {
            type: Number,
            default: 0,
            min: 0,
        },
        grossEarnings: {
            type: Number,
            required: true,
        },
        pf: {
            type: Number,
            required: true,
            min: 0,
        },
        professionalTax: {
            type: Number,
            required: true,
            min: 0,
        },
        otherDeductions: {
            type: Number,
            default: 0,
            min: 0,
        },
        totalDeductions: {
            type: Number,
            required: true,
            min: 0,
        },
        netSalary: {
            type: Number,
            required: true,
        },
        status: {
            type: String,
            enum: ["Generated", "Paid"],
            default: "Generated",
        },
        generatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        paidAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

payrollSchema.index({ employee: 1, month: 1, year: 1 }, { unique: true });

module.exports = mongoose.model("Payroll", payrollSchema);
