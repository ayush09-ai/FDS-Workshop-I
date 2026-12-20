const dns = require("dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

require("dotenv").config();
const mongoose = require("mongoose");
const User = require("./models/User");

async function createAdmin() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("MongoDB Connected");

        let admin = await User.findOne({
            email: "admin@hrms.com"
        });

        if (admin) {
            admin.name = "HRMS Admin";
            admin.password = "Admin@123";
            admin.role = "admin";
            admin.isActive = true;

            await admin.save();

            console.log("Existing user updated to Admin");
        } else {
            await User.create({
                name: "HRMS Admin",
                email: "admin@hrms.com",
                password: "Admin@123",
                role: "admin"
            });

            console.log("Admin account created successfully");
        }

    } catch (error) {
        console.log("Error:", error.message);
    } finally {
        await mongoose.disconnect();
    }
}

createAdmin();
