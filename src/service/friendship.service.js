import mongoose from "mongoose";
import { Friendship } from "../schema/friendship.model.js";
import { User } from "../schema/user/user.model.js";
import { Notification } from "../schema/notification.model.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import { getIo, getReceiverSocketId } from "../config/socket/socket.js";

class FriendshipService {
  // ১. ফ্রেন্ড রিকোয়েস্ট পাঠানো (Send Request)
  async sendFriendRequest({ requesterId, recipientId }) {
    if (requesterId.toString() === recipientId.toString()) {
      throw new AppError(
        "আপনি নিজেকে ফ্রেন্ড রিকোয়েস্ট পাঠাতে পারবেন না।",
        400,
      );
    }

    const recipientUser = await User.findById(recipientId);
    if (!recipientUser) {
      throw new AppError("ইউজার খুঁজে পাওয়া যায়নি।", 404);
    }

    // আগে থেকে কোনো সম্পর্ক (pending, accepted, বা blocked) আছে কিনা চেক করা
    const existingRelation = await Friendship.findOne({
      $or: [
        { requester: requesterId, recipient: recipientId },
        { requester: recipientId, recipient: requesterId },
      ],
    });

    if (existingRelation) {
      if (existingRelation.status === "accepted") {
        throw new AppError("আপনারা ইতিমধ্যেই বন্ধু।", 400);
      }
      if (existingRelation.status === "pending") {
        throw new AppError(
          "ইতিমধ্যেই একটি ফ্রেন্ড রিকোয়েস্ট পেন্ডিং আছে।",
          400,
        );
      }
      if (existingRelation.status === "blocked") {
        throw new AppError("এই ইউজারকে রিকোয়েস্ট পাঠানো সম্ভব নয়।", 403);
      }
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // যদি আগে rejected হয়ে থাকে তবে আপডেট করবে, নাহলে নতুন তৈরি করবে
      let friendship;
      if (existingRelation && existingRelation.status === "rejected") {
        existingRelation.requester = requesterId;
        existingRelation.recipient = recipientId;
        existingRelation.status = "pending";
        friendship = await existingRelation.save({ session });
      } else {
        const [newFriendship] = await Friendship.create(
          [
            {
              requester: requesterId,
              recipient: recipientId,
              status: "pending",
            },
          ],
          { session },
        );
        friendship = newFriendship;
      }

      // নোটিফিকেশন তৈরি
      const [createdNotification] = await Notification.create(
        [
          {
            recipient: recipientId,
            sender: requesterId,
            type: "friend_request",
          },
        ],
        { session },
      );

      await session.commitTransaction();

      // রিসিভার অনলাইনে থাকলে রিয়েল-টাইম নোটিফিকেশন পাঠানো
      const receiverSocketId = getReceiverSocketId(recipientId);
      if (receiverSocketId) {
        const senderInfo = await User.findById(requesterId)
          .select("name email profilePic")
          .lean();

        const io = getIo();
        io.to(receiverSocketId).emit("new_notification", {
          ...createdNotification.toObject(),
          sender: senderInfo,
        });
      }

      return friendship;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ২. ফ্রেন্ড রিকোয়েস্ট অ্যাক্সেপ্ট করা (Accept Request)
  async acceptFriendRequest({ userId, requesterId }) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const friendship = await Friendship.findOne({
        requester: requesterId,
        recipient: userId,
        status: "pending",
      }).session(session);

      if (!friendship) {
        throw new AppError("No pending friend requests found.", 404);
      }

      friendship.status = "accepted";
      await friendship.save({ session });

      // উভয় ইউজারের friendsCount ১ করে বাড়ানো
      await User.updateMany(
        { _id: { $in: [userId, requesterId] } },
        { $inc: { friendsCount: 1 } },
        { session },
      );

      // রিকোয়েস্টদাতার কাছে অ্যাক্সেপ্ট নোটিফিকেশন তৈরি
      const [createdNotification] = await Notification.create(
        [
          {
            recipient: requesterId,
            sender: userId,
            type: "friend_accept",
          },
        ],
        { session },
      );

      await session.commitTransaction();

      // রিকোয়েস্টদাতা অনলাইনে থাকলে রিয়েল-টাইম নোটিফিকেশন পাঠানো
      const receiverSocketId = getReceiverSocketId(requesterId);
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

      return friendship;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ৩. রিকোয়েস্ট ক্যানসেল, রিজেক্ট বা আনফ্রেন্ড করা (Remove / Cancel / Unfriend)
  async removeFriendship({ userId, targetUserId }) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const friendship = await Friendship.findOne({
        $or: [
          { requester: userId, recipient: targetUserId },
          { requester: targetUserId, recipient: userId },
        ],
        status: { $in: ["pending", "accepted"] },
      }).session(session);

      if (!friendship) {
        throw new AppError("কোনো ফ্রেন্ডশিপ বা রিকোয়েস্ট পাওয়া যায়নি।", 404);
      }

      const wasAccepted = friendship.status === "accepted";

      await Friendship.deleteOne({ _id: friendship._id }).session(session);

      // যদি আগে থেকে ফ্রেন্ড হয়ে থাকে (unfriend), তবে উভয়ের friendsCount ১ কমানো
      if (wasAccepted) {
        await User.updateMany(
          { _id: { $in: [userId, targetUserId] } },
          { $inc: { friendsCount: -1 } },
          { session },
        );
      }

      await session.commitTransaction();
      return {
        message: wasAccepted
          ? "আনফ্রেন্ড করা হয়েছে।"
          : "রিকোয়েস্ট বাতিল করা হয়েছে।",
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ৪. ইউজারকে ব্লক করা (Block User)
  async blockUser({ userId, targetUserId }) {
    if (userId.toString() === targetUserId.toString()) {
      throw new AppError("আপনি নিজেকে ব্লক করতে পারবেন না।", 400);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const existingRelation = await Friendship.findOne({
        $or: [
          { requester: userId, recipient: targetUserId },
          { requester: targetUserId, recipient: userId },
        ],
      }).session(session);

      if (existingRelation) {
        if (existingRelation.status === "blocked") {
          throw new AppError("এই ইউজার ইতিমধ্যেই ব্লক করা আছে।", 400);
        }

        const wasAccepted = existingRelation.status === "accepted";

        // যে ব্লক করছে সে requester হিসেবে সেভ হবে (যাতে পরে শুধু সেই আনব্লক করতে পারে)
        existingRelation.requester = userId;
        existingRelation.recipient = targetUserId;
        existingRelation.status = "blocked";
        await existingRelation.save({ session });

        if (wasAccepted) {
          await User.updateMany(
            { _id: { $in: [userId, targetUserId] } },
            { $inc: { friendsCount: -1 } },
            { session },
          );
        }
      } else {
        await Friendship.create(
          [
            {
              requester: userId,
              recipient: targetUserId,
              status: "blocked",
            },
          ],
          { session },
        );
      }

      await session.commitTransaction();
      return { message: "ইউজারকে ব্লক করা হয়েছে।" };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ৫. ইউজারকে আনব্লক করা (Unblock User)
  async unblockUser({ userId, targetUserId }) {
    const deleted = await Friendship.findOneAndDelete({
      requester: userId, // শুধুমাত্র যিনি ব্লক করেছেন তিনিই আনব্লক করতে পারবেন
      recipient: targetUserId,
      status: "blocked",
    });

    if (!deleted) {
      throw new AppError("ব্লক লিস্টে এই ইউজারকে পাওয়া যায়নি।", 404);
    }

    return { message: "ইউজারকে আনব্লক করা হয়েছে।" };
  }

  // ৬. ফ্রেন্ড লিস্ট ও পেন্ডিং রিকোয়েস্ট লিস্ট দেখা (Aggregation দিয়ে)
  async getFriendList({ userId, status = "accepted" }) {
    const userObjectId = new mongoose.Types.ObjectId(userId);

    const matchStage =
      status === "pending"
        ? { recipient: userObjectId, status: "pending" } // আমার কাছে আসা রিকোয়েস্ট
        : {
            $or: [{ requester: userObjectId }, { recipient: userObjectId }],
            status: "accepted",
          };

    return await Friendship.aggregate([
      { $match: matchStage },
      { $sort: { updatedAt: -1 } },
      {
        $addFields: {
          friendId: {
            $cond: {
              if: { $eq: ["$requester", userObjectId] },
              then: "$recipient",
              else: "$requester",
            },
          },
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "friendId",
          foreignField: "_id",
          as: "friendDetails",
          pipeline: [{ $project: { name: 1, email: 1, profilePic: 1 } }],
        },
      },
      { $unwind: "$friendDetails" },
      {
        $project: {
          _id: 1,
          status: 1,
          createdAt: 1,
          friend: "$friendDetails",
        },
      },
    ]);
  }
  // ৭. পেজিনেশনসহ বাকি সব ইউজারদের তালিকা (নতুন রিকোয়েস্ট পাঠানোর জন্য)
  async getAllAvailableUsers({ userId, page = 1, limit = 12 }) {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;

    // যাদের সাথে ইতিমধ্যে accepted, pending, বা blocked সম্পর্ক আছে তাদের বের করা
    const existingRelations = await Friendship.find({
      $or: [{ requester: userObjectId }, { recipient: userObjectId }],
      status: { $in: ["accepted", "pending", "blocked"] },
    })
      .select("requester recipient")
      .lean();

    const excludedIds = [userObjectId];
    existingRelations.forEach((rel) => {
      excludedIds.push(
        rel.requester.equals(userObjectId) ? rel.recipient : rel.requester,
      );
    });

    const filter = { _id: { $nin: excludedIds } };

    // প্যারালালি ইউজার লিস্ট এবং মোট সংখ্যা বের করা
    const [users, totalUsers] = await Promise.all([
      User.find(filter)
        .select("name email profilePic address")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalUsers / limit);

    return {
      users,
      pagination: {
        total: totalUsers,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  // ৮. পেজিনেশনসহ স্পেশাল সাজেশন (মিউচুয়াল ফ্রেন্ড বা একই ঠিকানার ইউজার)
  async getFriendSuggestions({ userId, page = 1, limit = 12 }) {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;

    const [currentUser, existingRelations] = await Promise.all([
      User.findById(userObjectId).select("address").lean(),
      Friendship.find({
        $or: [{ requester: userObjectId }, { recipient: userObjectId }],
      })
        .select("requester recipient status")
        .lean(),
    ]);

    const excludedIds = [userObjectId];
    const myFriendIds = [];

    existingRelations.forEach((rel) => {
      const otherId = rel.requester.equals(userObjectId)
        ? rel.recipient
        : rel.requester;

      if (["accepted", "pending", "blocked"].includes(rel.status)) {
        excludedIds.push(otherId);
      }
      if (rel.status === "accepted") {
        myFriendIds.push(otherId);
      }
    });

    let mutualFriendUserIds = [];
    if (myFriendIds.length > 0) {
      const friendsOfFriends = await Friendship.find({
        $or: [
          { requester: { $in: myFriendIds } },
          { recipient: { $in: myFriendIds } },
        ],
        status: "accepted",
      })
        .select("requester recipient")
        .lean();

      mutualFriendUserIds = friendsOfFriends.map((f) =>
        myFriendIds.some((id) => id.equals(f.requester))
          ? f.recipient
          : f.requester,
      );
    }

    const specialConditions = [];
    if (mutualFriendUserIds.length > 0) {
      specialConditions.push({ _id: { $in: mutualFriendUserIds } });
    }
    if (currentUser?.address?.addressText) {
      specialConditions.push({
        "address.addressText": {
          $regex: currentUser.address.addressText,
          $options: "i",
        },
      });
    }

    if (specialConditions.length === 0) {
      return {
        suggestions: [],
        pagination: { total: 0, page, limit, totalPages: 0, hasMore: false },
      };
    }

    const filter = {
      _id: { $nin: excludedIds },
      $or: specialConditions,
    };

    const [suggestions, totalSuggestions] = await Promise.all([
      User.find(filter)
        .select("name email profilePic address")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalSuggestions / limit);

    return {
      suggestions,
      pagination: {
        total: totalSuggestions,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  // ৯. ফিল্টারসহ (all, friends, non_friends) নাম বা ইমেইল দিয়ে ইউজার সার্চ করা
  async searchUsers({ userId, query, filter = "all", page = 1, limit = 12 }) {
    const cleanQuery = query?.trim();
    if (!cleanQuery) {
      return {
        users: [],
        pagination: { total: 0, page, limit, totalPages: 0, hasMore: false },
      };
    }

    const currentUserId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;

    // ১. বর্তমান ইউজারের সব সম্পর্ক (blocked, accepted, pending) একসাথে আনা
    const allRelations = await Friendship.find({
      $or: [{ requester: currentUserId }, { recipient: currentUserId }],
    }).lean();

    const blockedIds = [];
    const acceptedFriendIds = [];
    const relationMap = new Map();

    allRelations.forEach((rel) => {
      const isRequester = rel.requester.equals(currentUserId);
      const otherUserId = isRequester ? rel.recipient : rel.requester;
      const otherUserIdStr = otherUserId.toString();

      if (rel.status === "blocked") {
        blockedIds.push(otherUserId);
      } else if (rel.status === "accepted") {
        acceptedFriendIds.push(otherUserId);
        relationMap.set(otherUserIdStr, {
          friendshipStatus: "friends",
          friendshipId: rel._id,
        });
      } else if (rel.status === "pending") {
        relationMap.set(otherUserIdStr, {
          friendshipStatus: isRequester ? "request_sent" : "request_received",
          friendshipId: rel._id,
        });
      }
    });

    // ২. ফিল্টার অনুযায়ী আইডি শর্ত (Condition) তৈরি করা
    let idCondition = { $nin: [currentUserId, ...blockedIds] }; // ডিফল্ট: নিজেকে ও ব্লকড ইউজার বাদ

    if (filter === "friends") {
      // শুধুমাত্র যারা অলরেডি ফ্রেন্ড তাদের মধ্যেই খুঁজবে
      idCondition = { $in: acceptedFriendIds };
    } else if (filter === "non_friends") {
      // নিজেকে, ব্লকড ইউজারদের এবং অলরেডি ফ্রেন্ডদের বাদ দিয়ে বাকিদের খুঁজবে
      idCondition = {
        $nin: [currentUserId, ...blockedIds, ...acceptedFriendIds],
      };
    }

    // ৩. মূল সার্চ ফিল্টার
    const searchFilter = {
      _id: idCondition,
      $or: [
        { name: { $regex: cleanQuery, $options: "i" } },
        { email: { $regex: cleanQuery, $options: "i" } },
      ],
    };

    // ৪. ইউজার খুঁজে বের করা ও পেজিনেশন গণনা
    const [users, totalUsers] = await Promise.all([
      User.find(searchFilter)
        .select("name email profilePic address friendsCount")
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(searchFilter),
    ]);

    // ৫. প্রতিটি ইউজারের সাথে তার ফ্রেন্ডশিপ স্ট্যাটাস যুক্ত করা
    const formattedUsers = users.map((user) => {
      const relationInfo = relationMap.get(user._id.toString()) || {
        friendshipStatus: "none",
        friendshipId: null,
      };
      return { ...user, ...relationInfo };
    });

    const totalPages = Math.ceil(totalUsers / limit);

    return {
      users: formattedUsers,
      pagination: {
        total: totalUsers,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }
}

export const friendshipService = new FriendshipService();
