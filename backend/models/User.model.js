const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const userSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions('users', true),
);

module.exports = mongoose.model('User', userSchema);
