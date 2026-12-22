import mongoose from "mongoose";
import { FRIENDSHIP_STATUS } from "../constants/socialConstants.js";

const friendshipSchema = new mongoose.Schema(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: [
        FRIENDSHIP_STATUS.PENDING,
        FRIENDSHIP_STATUS.ACCEPTED,
        FRIENDSHIP_STATUS.BLOCKED,
        FRIENDSHIP_STATUS.REJECTED,
        FRIENDSHIP_STATUS.SUGGESTIONS,
      ],
      default: FRIENDSHIP_STATUS.PENDING,
    },
  },
  { timestamps: true },
);

// একই ইউজারকে ডুপ্লিকেট রিকোয়েস্ট পাঠানো আটকাতে Compound Unique Index
friendshipSchema.index({ requester: 1, recipient: 1 }, { unique: true });

// দ্রুত ফ্রেন্ড লিস্ট খুঁজে পাওয়ার জন্য ইনডেক্স
friendshipSchema.index({ recipient: 1, status: 1 });
friendshipSchema.index({ requester: 1, status: 1 });

export const Friendship = mongoose.model("Friendship", friendshipSchema);
