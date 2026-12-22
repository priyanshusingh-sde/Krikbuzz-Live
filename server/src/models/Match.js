import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, maxlength: 5 },
    squad: { type: [String], default: [] },
    bowlers: { type: [String], default: [] },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    teams: {
      type: [teamSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 2,
        message: 'A match must have exactly 2 teams',
      },
      required: true,
    },
    oversPerInnings: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
      default: 5,
    },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed'],
      default: 'live',
      required: true,
    },
    lastSeq: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    currentCycle: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    currentInnings: {
      type: Number,
      required: true,
      enum: [1, 2],
      default: 1,
    },
    target: {
      type: Number,
      default: null,
    },
    winner: {
      type: String,
      default: null,
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
    inningsSummaries: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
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

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
