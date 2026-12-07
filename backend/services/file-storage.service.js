exports.getDataStorageRoot = getDataStorageRoot;
exports.saveUploadedStatementFile = saveUploadedStatementFile;
exports.readUploadedStatementFile = readUploadedStatementFile;
exports.saveJobRetryPayload = saveJobRetryPayload;
exports.loadJobRetryPayload = loadJobRetryPayload;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
function sanitizeFileName(fileName) {
    const base = (0, node_path_1.basename)(fileName || 'statement.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
    return base.slice(0, 120) || 'statement.bin';
}
function getDataStorageRoot() {
    return (0, node_path_1.resolve)(process.env.SMARTSPEND_DATA_DIR || (0, node_path_1.join)(process.cwd(), 'data'));
}
function saveUploadedStatementFile(params) {
    const safeUser = params.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = (0, node_path_1.join)(getDataStorageRoot(), 'uploads', safeUser);
    (0, node_fs_1.mkdirSync)(dir, { recursive: true });
    const targetName = `${params.contentChecksum.slice(0, 16)}_${sanitizeFileName(params.fileName)}`;
    const fullPath = (0, node_path_1.join)(dir, targetName);
    if (!(0, node_fs_1.existsSync)(fullPath)) {
        (0, node_fs_1.writeFileSync)(fullPath, params.buffer);
    }
    return fullPath;
}
function readUploadedStatementFile(storedPath) {
    try {
        const resolved = (0, node_path_1.resolve)(storedPath);
        const uploadsRoot = (0, node_path_1.resolve)((0, node_path_1.join)(getDataStorageRoot(), 'uploads'));
        if (!resolved.startsWith(uploadsRoot) || !(0, node_fs_1.existsSync)(resolved)) {
            return null;
        }
        return (0, node_fs_1.readFileSync)(resolved);
    }
    catch {
        return null;
    }
}
function saveJobRetryPayload(jobId, items) {
    try {
        const dir = (0, node_path_1.join)(getDataStorageRoot(), 'job-payloads');
        (0, node_fs_1.mkdirSync)(dir, { recursive: true });
        const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
        (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, `${safeId}.json`), JSON.stringify(items), 'utf8');
    }
    catch {
        // Non-fatal in read-only or ephemeral test environments
    }
}
function loadJobRetryPayload(jobId) {
    try {
        const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const filePath = (0, node_path_1.join)(getDataStorageRoot(), 'job-payloads', `${safeId}.json`);
        if (!(0, node_fs_1.existsSync)(filePath))
            return null;
        const parsed = JSON.parse((0, node_fs_1.readFileSync)(filePath, 'utf8'));
        return Array.isArray(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
