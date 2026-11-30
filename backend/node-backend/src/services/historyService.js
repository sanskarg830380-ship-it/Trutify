import mongoose from 'mongoose';
import { Verification } from '../models/Verification.js';

/**
 * Persists a verification record to MongoDB if the database connection is active.
 * Fails safely without throwing if the database is offline.
 */
export const saveVerification = async (data) => {
  if (mongoose.connection.readyState !== 1) {
    // Database not connected; skip persistence safely
    return null;
  }

  try {
    const record = new Verification(data);
    await record.save();
    return record;
  } catch (err) {
    console.error(`Failed to persist verification record: ${err.message}`);
    return null;
  }
};

/**
 * Retrieves paginated verification history with optional filtering.
 */
export const getVerifications = async ({ page = 1, limit = 10, verdict, input_type } = {}) => {
  if (mongoose.connection.readyState !== 1) {
    return {
      records: [],
      pagination: { total: 0, page, limit, pages: 0 },
      is_database_connected: false
    };
  }

  const query = {};
  if (verdict) {
    query.verdict = verdict.toUpperCase();
  }
  if (input_type) {
    query.input_type = input_type.toUpperCase();
  }

  const skip = (Math.max(1, page) - 1) * limit;
  const [records, total] = await Promise.all([
    Verification.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean({ virtuals: true }),
    Verification.countDocuments(query)
  ]);

  return {
    records,
    pagination: {
      total,
      page: Number(page),
      limit: Number(limit),
      pages: Math.ceil(total / limit)
    },
    is_database_connected: true
  };
};

/**
 * Retrieves a single verification record by ID.
 */
export const getVerificationById = async (id) => {
  if (mongoose.connection.readyState !== 1) {
    return null;
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  return Verification.findById(id).lean({ virtuals: true });
};

/**
 * Deletes a verification record by ID.
 */
export const deleteVerificationById = async (id) => {
  if (mongoose.connection.readyState !== 1) {
    return null;
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  return Verification.findByIdAndDelete(id);
};
