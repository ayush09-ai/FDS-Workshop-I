const notFound = (req, res, next) => {
    return res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
};

const errorHandler = (err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Invalid JSON body" });
    }

    if (err.type === "entity.too.large" || err.status === 413) {
        return res.status(413).json({ message: "Request body too large" });
    }

    if (err.name === "CastError" || err.name === "ValidationError") {
        return res.status(400).json({ message: err.message });
    }

    const statusCode = err.status || err.statusCode || 500;
    const message =
        process.env.NODE_ENV === "production" && statusCode === 500
            ? "Internal server error"
            : err.message || "Internal server error";

    return res.status(statusCode).json({ message });
};

module.exports = { notFound, errorHandler };
