import mongoose from 'mongoose';

const wicketSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run_out', 'stumped'],
      required: true,
    },
    batterOut: {
      type: String,
      required: true,
      trim: true,
    },
    fielder: {
      type: String,
      default: null,
      trim: true,
    },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
    },
    cycle: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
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
    ball: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
    },
    runsOffBat: {
      type: Number,
      required: true,
      min: 0,
      max: 6,
      default: 0,
    },
    extras: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    extraType: {
      type: String,
      enum: ['wide', 'no-ball', 'bye', 'leg-bye', null],
      default: null,
    },
    isLegal: {
      type: Boolean,
      required: true,
      default: true,
    },
    wicket: {
      type: wicketSchema,
      default: null,
    },
    batter: {
      type: String,
      required: true,
      trim: true,
    },
    bowler: {
      type: String,
      required: true,
      trim: true,
    },
    commentary: {
      type: String,
      default: null,
      trim: true,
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

export const BALL_TTL_SECONDS = 24 * 60 * 60; // 24 hours safety net alongside KEEP_OLD_CYCLES

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, seq: 1 });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });
ballSchema.index({ createdAt: 1 }, { expireAfterSeconds: BALL_TTL_SECONDS });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
