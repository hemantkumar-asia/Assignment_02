const { randomUUID } = require('node:crypto');

function baseSchemaOptions(collection, includeTimestamps = true) {
  return {
    collection,
    versionKey: false,
    ...(includeTimestamps ? { timestamps: true } : {}),
    toJSON: {
      virtuals: false,
      transform(_doc, ret) {
        if (ret._id !== undefined) {
          ret.id = ret._id;
          delete ret._id;
        }
        return ret;
      },
    },
    toObject: {
      virtuals: false,
      transform(_doc, ret) {
        if (ret._id !== undefined) {
          ret.id = ret._id;
          delete ret._id;
        }
        return ret;
      },
    },
  };
}

function uuidIdField() {
  return { type: String, default: () => randomUUID() };
}

module.exports = { baseSchemaOptions, uuidIdField };
