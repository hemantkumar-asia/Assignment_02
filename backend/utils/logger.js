function log(level, message, meta) {
  const payload = {
    level,
    message,
    ...(meta || {}),
    ts: new Date().toISOString(),
  };
  const serialized = JSON.stringify(payload);
  if (level === 'error') {
    console.error(serialized);
  } else {
    console.log(serialized);
  }
}

module.exports = {
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta),
  debug: (msg, meta) => {
    if (process.env.LOG_LEVEL === 'debug') {
      log('debug', msg, meta);
    }
  },
};
