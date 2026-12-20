const dns = require("dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

require("dotenv").config();
const mongoose = require("mongoose");
const User = require("./models/User");
const Department = require("./models/Department");
const Employee = require("./models/Employee");

(async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);

        const dept = await Department.create({
            name: "TestDept_IT",
            description: "Temporary test department",
        });
        const user = await User.create({
            name: "Model Test",
            email: "modeltest@example.com",
            password: "123456",
        });
        const emp = await Employee.create({
            employeeId: "emptest1",
            user: user._id,
            name: "Model Test",
            email: "modeltest@example.com",
            phone: "9876543210",
            department: dept._id,
            designation: "Software Developer",
            salary: 45000,
        });

        dept.manager = emp._id;
        await dept.save();

        const found = await Employee.findById(emp._id)
            .populate("department", "name")
            .populate("user", "email role");

        console.log("1. Employee ID uppercase:", found.employeeId);
        console.log("2. Default status:", found.status);
        console.log("3. Populated department:", found.department.name);
        console.log("4. Populated user role:", found.user.role);

        try {
            await Employee.create({
                employeeId: "EMPTEST2",
                user: new mongoose.Types.ObjectId(),
                name: "Bad Phone",
                email: "badphone@example.com",
                phone: "123",
                department: dept._id,
                designation: "Tester",
                salary: 1000,
            });
            console.log("5. Bad phone: FAIL (should have been rejected)");
        } catch (e) {
            console.log("5. Bad phone rejected: PASS");
        }

        try {
            await Employee.create({
                employeeId: "EMPTEST1",
                user: new mongoose.Types.ObjectId(),
                name: "Duplicate",
                email: "duplicate@example.com",
                department: dept._id,
                designation: "Tester",
                salary: 1000,
            });
            console.log("6. Duplicate employeeId: FAIL (should have been rejected)");
        } catch (e) {
            console.log("6. Duplicate employeeId rejected: PASS");
        }
    } catch (error) {
        console.log("Error:", error.message);
    } finally {
        await Employee.deleteMany({ employeeId: { $in: ["EMPTEST1", "EMPTEST2"] } });
        await User.deleteOne({ email: "modeltest@example.com" });
        await Department.deleteOne({ name: "TestDept_IT" });
        console.log("Cleanup done");
        await mongoose.disconnect();
    }
})();