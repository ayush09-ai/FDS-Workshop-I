
const dns = require("dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

require("dotenv").config();

const mongoose = require("mongoose");
const User = require("./models/User");

(async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("MongoDB Connected Successfully");

        const u = await User.create({
            name: "Test User",
            email: "test@example.com",
            password: "123456",
        });

        const found = await User.findById(u._id).select("+password");

        console.log("Password hashed:", found.password !== "123456");
        console.log("Hash starts with:", found.password.slice(0, 7));
        console.log("Correct password match:", await found.matchPassword("123456"));
        console.log("Wrong password match:", await found.matchPassword("wrong"));
        console.log("Default role:", u.role);

        await User.deleteOne({ _id: u._id });

        console.log("Test user deleted successfully");
    } catch (error) {
        console.log("Error:", error.message);
    } finally {
        await mongoose.disconnect();
    }
})();
