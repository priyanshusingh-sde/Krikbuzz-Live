import mongoose from 'mongoose';

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

const predictionSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    cycle: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    innings: {
      type: Number,
      required: true,
      enum: [1, 2],
    },
    over: {
      type: Number,
      required: true,
      min: 1,
    },
    bucket: {
      type: String,
      required: true,
      enum: PREDICTION_BUCKETS,
    },
    status: {
      type: String,
      enum: ['pending', 'scored'],
      default: 'pending',
      required: true,
    },
    actualRuns: {
      type: Number,
      default: null,
    },
    points: {
      type: Number,
      default: 0,
      required: true,
    },
    scoredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const PREDICTION_TTL_SECONDS = 24 * 60 * 60; // 24 hours

predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);
predictionSchema.index({ createdAt: 1 }, { expireAfterSeconds: PREDICTION_TTL_SECONDS });

export const Prediction =
  mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);
