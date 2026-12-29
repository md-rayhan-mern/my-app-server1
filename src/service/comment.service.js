import mongoose from "mongoose";
import { Comment } from "../schema/comment.model.js";
import { Post } from "../schema/post.model.js";
import { Notification } from "../schema/notification.model.js";
import { Reaction } from "../schema/reaction.model.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import {
  getIo,
  getReceiverSocketId,
  isUserOnline,
} from "../config/socket/socket.js";
import {
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
  REACTION_TARGETS,
} from "../constants/socialConstants.js";

class CommentService {
  // ১. সরাসরি পোস্টে কমেন্ট বা কমেন্টের রিপ্লাই তৈরি করা
  async createComment({ userId, postId, content, parentCommentId = null }) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const post = await Post.findById(postId).session(session);
      if (!post) {
        throw new AppError("Post not found.", 404);
      }

      let parentComment = null;
      if (parentCommentId) {
        parentComment =
          await Comment.findById(parentCommentId).session(session);
        if (!parentComment) {
          throw new AppError("Parent comment not found.", 404);
        }
        if (!parentComment.postId.equals(postId)) {
          throw new AppError(
            "Parent comment does not belong to this post.",
            400,
          );
        }
      }

      // কমেন্ট তৈরি
      const [newComment] = await Comment.create(
        [
          {
            postId,
            author: userId,
            content,
            parentCommentId: parentCommentId || null,
          },
        ],
        { session },
      );

      // পোস্টের মোট commentsCount ১ বাড়ানো
      await Post.findByIdAndUpdate(
        postId,
        { $inc: { commentsCount: 1 } },
        { session },
      );

      // নোটিফিকেশন পাঠানো (নিজের পোস্ট বা কমেন্ট না হলে)
      const recipientId = parentComment ? parentComment.author : post.author;
      let createdNotification = null; // <-- ২. সকেটে পাঠানোর জন্য ভেরিয়েবল নেওয়া হয়েছে
      if (!recipientId.equals(userId)) {
        const [notif] = await Notification.create(
          // <-- এখানে 'const [notif] =' যোগ করতে হবে
          [
            {
              recipient: recipientId,
              sender: userId,
              type: parentComment
                ? NOTIFICATION_TYPES.REPLY
                : NOTIFICATION_TYPES.COMMENT,
              commentId: newComment._id, // <-- কমেন্টের আইডিটিও রাখুন
              postId,
            },
          ],
          { session },
        );
        createdNotification = notif;
      }

      await session.commitTransaction();
      // ৫. কমেন্টদাতার নাম ও ছবি পপুলেট করা হলো (আগে এটা return-এর সাথে ছিল)
      const populatedComment = await newComment.populate(
        "author",
        "name email profilePic",
      );

      // ৬. নতুন যুক্ত করা হয়েছে: রিসিভার অনলাইনে থাকলে সকেটে রিয়েল-টাইম নোটিফিকেশন পাঠানো
      if (createdNotification) {
        const receiverSocketId = getReceiverSocketId(recipientId);
        if (receiverSocketId) {
          const io = getIo();
          io.to(receiverSocketId).emit(SOCKET_EVENTS.NEW_NOTIFICATION, {
            ...createdNotification.toObject(),
            sender: populatedComment.author, // কমেন্টদাতার নাম ও ছবি পাঠানো হলো
          });
        }
      }
      return {
        ...populatedComment.toObject(),
        repliesCount: 0,
        userReaction: null,
      }; // <-- ৭. পপুলেট করা কমেন্টটি রিটার্ন করা হলো
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ২. পোস্টের মূল কমেন্ট বা কোনো কমেন্টের রিপ্লাই দেখা
  async getComments({
    userId = null,
    page = 1,
    limit = 10,
    postId,
    parentCommentId = null,
  }) {
    const skip = (page - 1) * limit;
    const filter = {
      postId,
      parentCommentId: parentCommentId || null,
    };
    // <-- ৩. মূল কমেন্ট এবং মোট কমেন্টের সংখ্যা একসাথে (parallel) বের করা হচ্ছে
    const [comments, totalComments] = await Promise.all([
      Comment.find(filter)
        .populate("author", "name email profilePic")
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Comment.countDocuments(filter),
    ]);
    // <-- ৪. কোনো কমেন্ট না থাকলে খালি অ্যারে ও পেজিনেশন রিটার্ন করা
    if (comments.length === 0) {
      return {
        comments: [],
        pagination: {
          total: 0,
          page,
          limit,
          totalPages: 0,
          hasMore: false,
        },
      };
    }

    const commentIds = comments.map((c) => c._id);
    // <-- ৫. প্রতিটি কমেন্টের রিপ্লাই সংখ্যা এবং বর্তমান ইউজারের রিঅ্যাকশন একসাথে বের করা
    const [replyCounts, userReactions] = await Promise.all([
      Comment.aggregate([
        { $match: { parentCommentId: { $in: commentIds } } },
        { $group: { _id: "$parentCommentId", count: { $sum: 1 } } },
      ]),
      userId
        ? Reaction.find({
            userId,
            targetId: { $in: commentIds },
            targetType: REACTION_TARGETS.COMMENT,
          })
            .select("targetId type")
            .lean()
        : Promise.resolve([]),
    ]);
    // <-- ৬. দ্রুত খুঁজে পাওয়ার জন্য Map তৈরি করা
    const replyCountMap = new Map(
      replyCounts.map((r) => [r._id.toString(), r.count]),
    );
    const userReactionMap = new Map(
      userReactions.map((r) => [r.targetId.toString(), r.type]),
    );

    // <-- ৭. প্রতিটি কমেন্টের সাথে repliesCount, userReaction এবং author.isOnline জুড়ে দেওয়া
    const formattedComments = comments.map((comment) => {
      const idStr = comment._id.toString();
      return {
        ...comment,
        repliesCount: replyCountMap.get(idStr) || 0,
        userReaction: userReactionMap.get(idStr) || null,
        author: comment.author
          ? {
              ...comment.author,
              isOnline: isUserOnline(comment.author._id),
            }
          : null,
      };
    });
    const totalPages = Math.ceil(totalComments / limit);

    return {
      comments: formattedComments,
      pagination: {
        total: totalComments,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }
}

export const commentService = new CommentService();
