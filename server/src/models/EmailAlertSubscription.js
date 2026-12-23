import mongoose from 'mongoose';

const emailAlertSubscriptionSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    enabled: {
      type: Boolean,
      default: true,
      required: true,
    },
    lastSentSeq: {
      type: Number,
      default: 0,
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

emailAlertSubscriptionSchema.index({ matchId: 1, userId: 1 }, { unique: true });

export const EmailAlertSubscription =
  mongoose.models.EmailAlertSubscription ||
  mongoose.model('EmailAlertSubscription', emailAlertSubscriptionSchema);
