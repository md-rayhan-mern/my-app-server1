import mongoose from "mongoose";
import { Reaction } from "../schema/reaction.model.js";
import { Post } from "../schema/post.model.js";
import { User } from "../schema/user/user.model.js";
import { Comment } from "../schema/comment.model.js";
import { Notification } from "../schema/notification.model.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import { getIo, getReceiverSocketId } from "../config/socket/socket.js";
import {
  NOTIFICATION_TYPES,
  VALID_REACTION_LIST,
  REACTION_TARGETS,
  SOCKET_EVENTS,
  REACTION_TYPES,
} from "../constants/socialConstants.js";

class ReactionService {
  async toggleReaction({ userId, targetId, targetType, type }) {
    if (!VALID_REACTION_LIST.includes(type)) {
      throw new AppError("Invalid reaction type.", 400);
    }
    if (!Object.values(REACTION_TARGETS).includes(targetType)) {
      throw new AppError("Invalid reaction target.", 400);
    }
    const TargetModel = targetType === REACTION_TARGETS.POST ? Post : Comment;
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const targetDoc = await TargetModel.findById(targetId).session(session);
      if (!targetDoc) {
        throw new AppError(`${targetType} not found.`, 404);
      }
      const existingReaction = await Reaction.findOne({
        userId,
        targetId,
        targetType,
      }).session(session);

      let updateQuery = {};
      let currentReaction = null;
      let createdNotification = null; // <-- ৩. সকেটে পাঠানোর জন্য ভেরিয়েবল নেওয়া হলো

      if (!existingReaction) {
        // নতুন রিঅ্যাক্ট যোগ করা
        await Reaction.create([{ userId, targetId, targetType, type }], {
          session,
        });
        updateQuery = {
          $inc: {
            [`reactionCounts.${type}`]: 1,
            "reactionCounts.total": 1,
          },
        };
        currentReaction = type;
        // নিজের পোস্টে নিজে রিঅ্যাক্ট না দিলে নোটিফিকেশন তৈরি করা
        if (!targetDoc.author.equals(userId)) {
          const [notif] = await Notification.create(
            [
              {
                recipient: targetDoc.author,
                sender: userId,
                type: NOTIFICATION_TYPES.LIKE,
                reactionType: type, // <-- ৪. আপনার স্কিমার reactionType ফিল্ড
                commentId:
                  targetType === REACTION_TARGETS.COMMENT ? targetId : null, // <-- ৫. কমেন্টে রিয়্যাক্ট হলে commentId বসবে
                postId:
                  targetType === REACTION_TARGETS.POST
                    ? targetId
                    : targetDoc.postId,
              },
            ],
            { session },
          );
          createdNotification = notif; // <-- ৬. সেভ হওয়া নোটিফিকেশনটি রাখা হলো
        }
      } else if (existingReaction.type === type) {
        // রিঅ্যাক্ট তুলে নেওয়া (Undo)
        await Reaction.deleteOne({ _id: existingReaction._id }).session(
          session,
        );
        updateQuery = {
          $inc: {
            [`reactionCounts.${type}`]: -1,
            "reactionCounts.total": -1,
          },
        };
        currentReaction = null;
      } else {
        // রিঅ্যাক্ট পরিবর্তন করা (Switch)
        const oldType = existingReaction.type;
        existingReaction.type = type;
        await existingReaction.save({ session });

        updateQuery = {
          $inc: {
            [`reactionCounts.${oldType}`]: -1,
            [`reactionCounts.${type}`]: 1,
          },
        };

        currentReaction = type;
      }
      const updatedTarget = await TargetModel.findByIdAndUpdate(
        targetId,
        updateQuery,
        { returnDocument: "after", session },
      ).select("reactionCounts");

      await session.commitTransaction();
      // ৭. ট্রানজ্যাকশন সফল হওয়ার পর রিসিভার অনলাইনে থাকলে সকেটে পাঠানো
      if (createdNotification) {
        const receiverSocketId = getReceiverSocketId(targetDoc.author);
        if (receiverSocketId) {
          const senderInfo = await User.findById(userId)
            .select("name email profilePic")
            .lean();

          const io = getIo();
          io.to(receiverSocketId).emit("new_notification", {
            ...createdNotification.toObject(),
            sender: senderInfo,
          });
        }
      }

      return {
        reactionCounts: updatedTarget.reactionCounts,
        userReaction: currentReaction,
      };
    } catch (error) {
      await session.abortTransaction();
      throw error; // asyncHandler এটি ধরে গ্লোবাল এরর মিডলওয়্যারে পাঠাবে
    } finally {
      session.endSession();
    }
  }
}

export const reactionService = new ReactionService();
