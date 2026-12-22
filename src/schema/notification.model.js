import mongoose from "mongoose";
import {
  NOTIFICATION_TYPES,
  VALID_REACTION_LIST,
} from "../constants/socialConstants.js";

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: Object.values(NOTIFICATION_TYPES),
    },
    reactionType: {
      type: String,
      enum: VALID_REACTION_LIST,
      default: null,
    },
    commentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      default: null,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

// ইউজারের আনরিড বা সাম্প্রতিক নোটিফিকেশন দ্রুত আনার জন্য
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model("Notification", notificationSchema);
