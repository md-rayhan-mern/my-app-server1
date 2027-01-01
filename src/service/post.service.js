import mongoose from "mongoose";
import { Post } from "../schema/post.model.js";
import { Friendship } from "../schema/friendship.model.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import { uploadOnCloudinary } from "../utils/cloudinary/cloudinary.js";
import { Notification } from "../schema/notification.model.js";
import { getIo, getReceiverSocketId } from "../config/socket/socket.js";

class PostService {
  // নতুন পোস্ট তৈরি করার সার্ভিস
  //files = []
  async createPost({ author, content, files = [], privacy }) {
    const cleanContent = content?.trim() || "";

    // ১. প্রাথমিক চেক: লেখা বা ফাইল কোনোটিই না থাকলে এরর থ্রো করবে
    if (!cleanContent && files.length === 0) {
      throw new AppError(
        "পোস্টে অবশ্যই কিছু লেখা অথবা ছবি/ভিডিও থাকতে হবে।",
        400,
      );
    }
    // <-- ৪.সব ফাইল প্যারালালি Cloudinary-তে আপলোড করে [{ url, type }] তৈরি করা
    const media = [];
    if (files.length > 0) {
      const uploadResults = await Promise.all(
        files.map((file) => uploadOnCloudinary(file.path)),
      );

      uploadResults.forEach((result, index) => {
        if (result?.secure_url) {
          const isVideo = files[index].mimetype.startsWith("video/");
          media.push({
            url: result.secure_url,
            type: isVideo ? "video" : "image",
          });
        }
      });
    }
    // ২. চূড়ান্ত চেক: ফাইল আপলোড ফেইল করলে যেন খালি পোস্ট সেভ না হয়
    if (!cleanContent && media.length === 0) {
      throw new AppError(
        "ছবি বা ভিডিও আপলোড ব্যর্থ হয়েছে, দয়া করে আবার চেষ্টা করুন।",
        500,
      );
    }
    const post = await Post.create({
      author,
      content: cleanContent,
      media,
      privacy,
    });
    // পোস্ট তৈরি হওয়ার পর পোস্টদাতার নাম ও ছবি যুক্ত করে রিটার্ন করবে
    //return await post.populate("author", "name profilePic");
    const populatedPost = await post.populate("author", "name profilePic");
    // --- নতুন পোস্টের রিয়েল-টাইম নোটিফিকেশন লজিক শুরু ---
    // প্রাইভেসি যদি 'only_me' না হয়, তবেই বন্ধুদের কাছে নোটিফিকেশন যাবে
    if (post.privacy !== "only_me") {
      const authorObjectId = new mongoose.Types.ObjectId(author);

      // ১. ইউজারের সব accepted বন্ধুদের আইডি বের করা
      const friendships = await Friendship.find({
        $or: [{ requester: authorObjectId }, { recipient: authorObjectId }],
        status: "accepted",
      })
        .select("requester recipient")
        .lean();

      const friendIds = friendships.map((f) =>
        f.requester.equals(authorObjectId) ? f.recipient : f.requester,
      );

      // ২. যদি ইউজারের অন্তত ১ জন বন্ধু থাকে
      if (friendIds.length > 0) {
        // সব বন্ধুর জন্য ডাটাবেজে একসাথে নোটিফিকেশন সেভ করা (Bulk Insert)
        const notificationsData = friendIds.map((friendId) => ({
          recipient: friendId,
          sender: authorObjectId,
          type: "new_post",
          postId: post._id,
        }));

        const savedNotifications =
          await Notification.insertMany(notificationsData);

        // ৩. যেসব বন্ধু বর্তমানে অনলাইনে আছে, তাদের কাছে সকেটে রিয়েল-টাইম ডেটা পাঠানো
        const io = getIo();
        savedNotifications.forEach((notif) => {
          const receiverSocketId = getReceiverSocketId(notif.recipient);
          if (receiverSocketId) {
            io.to(receiverSocketId).emit("new_notification", {
              ...notif.toObject(),
              sender: populatedPost.author, // { _id, name, profilePic } ইতিমধ্যেই পপুলেট করা আছে!
            });
          }
        });
      }
    }
    // --- নতুন পোস্টের রিয়েল-টাইম নোটিফিকেশন লজিক শেষ ---
    return {
      ...populatedPost.toObject(),
      userReaction: null, // <-- ৫. নতুন যুক্ত করুন: নিউজফিডের সাথে ডাটা স্ট্রাকচার মিল রাখার জন্য
      latestComments: [],
    };
  }

  // হোম নিউজফিড জেনারেট করার সার্ভিস (Aggregation Pipeline)
  async getNewsFeed({ userId = null, cursor = null, limit = 10 }) {
    let matchCondition = { privacy: "public" };
    let currentUserId = null;

    if (userId) {
      currentUserId = new mongoose.Types.ObjectId(userId);
      const friendships = await Friendship.find({
        $or: [{ requester: currentUserId }, { recipient: currentUserId }],
        status: "accepted",
      })
        .select("requester recipient")
        .lean();

      const friendIds = friendships.map((f) =>
        f.requester.equals(currentUserId) ? f.recipient : f.requester,
      );
      // friendIds.push(currentUserId);

      matchCondition = {
        $or: [
          { privacy: "public" }, // ১. পৃথিবীর যেকারো করা সব পাবলিক পোস্ট (ফ্রেন্ড হোক বা না হোক)
          { privacy: "friends", author: { $in: friendIds } }, // ২. শুধুমাত্র আপনার ফ্রেন্ডদের করা 'friends' পোস্ট
          { author: currentUserId }, // ৩. আপনার নিজের করা সব পোস্ট (public, friends, এবং only_me)
        ],
      };
    }

    // কার্সর থাকলে তার আগের পোস্টগুলো ফিল্টার করা (Lazy Loading)
    if (cursor) {
      matchCondition.createdAt = { $lt: new Date(cursor) };
    }

    // আরও পোস্ট আছে কি না তা বোঝার জন্য limit + 1 টা ডাটা আনা
    const posts = await Post.aggregate([
      { $match: matchCondition },
      { $sort: { createdAt: -1 } },
      { $limit: limit + 1 },
      {
        $lookup: {
          from: "users",
          localField: "author",
          foreignField: "_id",
          as: "author",
          pipeline: [{ $project: { name: 1, profilePic: 1 } }],
        },
      },
      { $unwind: "$author" },

      {
        $lookup: {
          from: "comments",
          let: { postId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$postId", "$$postId"] },
                    { $eq: ["$parentCommentId", null] }, // শুধু মূল কমেন্ট, রিপ্লাই নয়
                  ],
                },
              },
            },
            { $sort: { createdAt: -1 } }, // সর্বশেষ ২টি কমেন্ট নেওয়ার জন্য
            { $limit: 2 },
            {
              $lookup: {
                from: "users",
                localField: "author",
                foreignField: "_id",
                as: "author",
                pipeline: [{ $project: { name: 1, profilePic: 1 } }],
              },
            },
            { $unwind: "$author" },
            { $sort: { createdAt: 1 } },
            {
              $lookup: {
                from: "comments",
                localField: "_id",
                foreignField: "parentCommentId",
                as: "replies",
              },
            },
            {
              $addFields: {
                repliesCount: { $size: "$replies" }, // প্রতিটি প্রিভিউ কমেন্টের রিপ্লাই সংখ্যা
              },
            },
            {
              $project: {
                replies: 0, // বাড়তি অ্যারে বাদ দিয়ে শুধু সংখ্যাটি রাখা হলো
              },
            },
            ...(currentUserId
              ? [
                  {
                    $lookup: {
                      from: "reactions",
                      let: { commentId: "$_id" },
                      pipeline: [
                        {
                          $match: {
                            $expr: {
                              $and: [
                                { $eq: ["$targetId", "$$commentId"] },
                                { $eq: ["$userId", currentUserId] },
                                { $eq: ["$targetType", "Comment"] },
                              ],
                            },
                          },
                        },
                      ],
                      as: "userReaction",
                    },
                  },
                  {
                    $addFields: {
                      userReaction: {
                        $ifNull: [
                          { $arrayElemAt: ["$userReaction.type", 0] },
                          null,
                        ],
                      },
                    },
                  },
                ]
              : [{ $addFields: { userReaction: null } }]),
          ],
          as: "latestComments",
        },
      },
      ...(currentUserId
        ? [
            {
              $lookup: {
                from: "reactions",
                let: { postId: "$_id" },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ["$targetId", "$$postId"] },
                          { $eq: ["$userId", currentUserId] },
                          { $eq: ["$targetType", "Post"] },
                        ],
                      },
                    },
                  },
                ],
                as: "userReaction",
              },
            },
            {
              $addFields: {
                userReaction: {
                  $ifNull: [{ $arrayElemAt: ["$userReaction.type", 0] }, null],
                },
              },
            },
          ]
        : [{ $addFields: { userReaction: null } }]),
    ]);

    // চেক করা আরও পোস্ট বাকি আছে কি না
    const hasMore = posts.length > limit;
    if (hasMore) posts.pop(); // বাড়তি ১টি পোস্ট বাদ দেওয়া

    // পরবর্তী রিকোয়েস্টের জন্য শেষ পোস্টের সময়টি কার্সর হিসেবে সেট করা
    const nextCursor =
      posts.length > 0 ? posts[posts.length - 1].createdAt : null;

    return { posts, nextCursor, hasMore };
  }
}

export const postService = new PostService();
