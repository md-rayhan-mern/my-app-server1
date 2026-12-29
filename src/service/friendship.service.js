import mongoose from "mongoose";
import { Friendship } from "../schema/friendship.model.js";
import { User } from "../schema/user/user.model.js";
import { Notification } from "../schema/notification.model.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import {
  getIo,
  getReceiverSocketId,
  isUserOnline,
} from "../config/socket/socket.js";
import {
  FRIENDSHIP_STATUS,
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
  SEARCH_FILTERS,
} from "../constants/socialConstants.js";

class FriendshipService {
  // 1. Sending a friend request
  async sendFriendRequest({ requesterId, recipientId }) {
    if (requesterId.toString() === recipientId.toString()) {
      throw new AppError("You cannot send a friend request to yourself.", 400);
    }

    const recipientUser = await User.findById(recipientId);
    if (!recipientUser) {
      throw new AppError("User not found.", 404);
    }

    // Checking whether any relationship (pending, accepted, or blocked) already exists
    const existingRelation = await Friendship.findOne({
      $or: [
        { requester: requesterId, recipient: recipientId },
        { requester: recipientId, recipient: requesterId },
      ],
    });

    if (existingRelation) {
      if (existingRelation.status === FRIENDSHIP_STATUS.ACCEPTED) {
        throw new AppError("You are already friends.", 400);
      }
      if (existingRelation.status === FRIENDSHIP_STATUS.PENDING) {
        throw new AppError("There is already a pending friend request.", 400);
      }
      if (existingRelation.status === FRIENDSHIP_STATUS.BLOCKED) {
        throw new AppError(
          "It is not possible to send a request to this user.",
          403,
        );
      }
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // If it has been rejected previously, update it; otherwise, create a new one.
      let friendship;
      if (
        existingRelation &&
        existingRelation.status === FRIENDSHIP_STATUS.REJECTED
      ) {
        existingRelation.requester = requesterId;
        existingRelation.recipient = recipientId;
        existingRelation.status = FRIENDSHIP_STATUS.PENDING;
        friendship = await existingRelation.save({ session });
      } else {
        const [newFriendship] = await Friendship.create(
          [
            {
              requester: requesterId,
              recipient: recipientId,
              status: FRIENDSHIP_STATUS.PENDING,
            },
          ],
          { session },
        );
        friendship = newFriendship;
      }

      // Create notification
      const [createdNotification] = await Notification.create(
        [
          {
            recipient: recipientId,
            sender: requesterId,
            type: NOTIFICATION_TYPES.FRIEND_REQUEST,
          },
        ],
        { session },
      );

      await session.commitTransaction();

      // Sending real-time notifications when the receiver is online
      const receiverSocketId = getReceiverSocketId(recipientId);
      if (receiverSocketId) {
        const senderInfo = await User.findById(requesterId)
          .select("name email profilePic")
          .lean();

        // রিসিভারের সাপেক্ষে প্রেরকের মিউচুয়াল ফ্রেন্ড ও isOnline স্ট্যাটাস বের করা
        const [senderWithMutual] = await this.attachMutualFriendsCount(
          recipientId,
          [senderInfo],
          false,
        );

        const io = getIo();
        io.to(receiverSocketId).emit(SOCKET_EVENTS.NEW_NOTIFICATION, {
          ...createdNotification.toObject(),
          sender: senderWithMutual,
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

  // 2. Accept friend Request
  async acceptFriendRequest({ userId, requesterId }) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const friendship = await Friendship.findOne({
        requester: requesterId,
        recipient: userId,
        status: FRIENDSHIP_STATUS.PENDING,
      }).session(session);

      if (!friendship) {
        throw new AppError("No pending friend requests found.", 404);
      }

      friendship.status = FRIENDSHIP_STATUS.ACCEPTED;
      await friendship.save({ session });

      // Increment the `friendsCount` for both users by 1.
      await User.updateMany(
        { _id: { $in: [userId, requesterId] } },
        { $inc: { friendsCount: 1 } },
        { session },
      );

      // Generate an acceptance notification for the requester
      const [createdNotification] = await Notification.create(
        [
          {
            recipient: requesterId,
            sender: userId,
            type: NOTIFICATION_TYPES.FRIEND_ACCEPT,
          },
        ],
        { session },
      );

      await session.commitTransaction();

      // Sending real-time notifications if the requester is online
      const receiverSocketId = getReceiverSocketId(requesterId);
      if (receiverSocketId) {
        const senderInfo = await User.findById(userId)
          .select("name email profilePic")
          .lean();

        // রিকোয়েস্ট পাঠানো ব্যক্তির (requesterId) সাপেক্ষে অ্যাক্সেপ্টকারীর (userId) মিউচুয়াল ফ্রেন্ড ও isOnline স্ট্যাটাস বের করা
        const [senderWithMutual] = await this.attachMutualFriendsCount(
          requesterId,
          [senderInfo],
          false,
        );

        const io = getIo();
        io.to(receiverSocketId).emit(SOCKET_EVENTS.NEW_NOTIFICATION, {
          ...createdNotification.toObject(),
          sender: senderWithMutual,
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

  // 3. Remove / Cancel / Unfriend request
  async removeFriendship({ userId, targetUserId }) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const friendship = await Friendship.findOne({
        $or: [
          { requester: userId, recipient: targetUserId },
          { requester: targetUserId, recipient: userId },
        ],
        status: {
          $in: [FRIENDSHIP_STATUS.PENDING, FRIENDSHIP_STATUS.ACCEPTED],
        },
      }).session(session);

      if (!friendship) {
        throw new AppError("Friendship or pending request not found.", 404);
      }

      const wasAccepted = friendship.status === FRIENDSHIP_STATUS.ACCEPTED;

      await Friendship.deleteOne({ _id: friendship._id }).session(session);

      // If they were already friends, decrease the `friendsCount` for both by 1.
      if (wasAccepted) {
        await User.updateMany(
          { _id: { $in: [userId, targetUserId] }, friendsCount: { $gt: 0 } },
          { $inc: { friendsCount: -1 } },
          { session },
        );
      }

      await session.commitTransaction();
      return {
        message: wasAccepted
          ? "You have been unfriended."
          : "The request has been cancelled.",
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // 4. Block User
  async blockUser({ userId, targetUserId }) {
    if (userId.toString() === targetUserId.toString()) {
      throw new AppError("You cannot block yourself.", 400);
    }
    const targetUser = await User.findById(targetUserId).select("_id").lean();
    if (!targetUser) {
      throw new AppError("User not found.", 404);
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
        if (existingRelation.status === FRIENDSHIP_STATUS.BLOCKED) {
          throw new AppError("This user is already blocked.", 400);
        }

        const wasAccepted =
          existingRelation.status === FRIENDSHIP_STATUS.ACCEPTED;

        // The person who initiates the block will be saved as the 'requester' (so that, later, only they can unblock).
        existingRelation.requester = userId;
        existingRelation.recipient = targetUserId;
        existingRelation.status = FRIENDSHIP_STATUS.BLOCKED;
        await existingRelation.save({ session });

        if (wasAccepted) {
          await User.updateMany(
            { _id: { $in: [userId, targetUserId] }, friendsCount: { $gt: 0 } },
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
              status: FRIENDSHIP_STATUS.BLOCKED,
            },
          ],
          { session },
        );
      }

      await session.commitTransaction();
      return { message: "The user has been blocked." };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // 5. Unblock User
  async unblockUser({ userId, targetUserId }) {
    const deleted = await Friendship.findOneAndDelete({
      requester: userId, // Only the person who blocked can unblock.
      recipient: targetUserId,
      status: FRIENDSHIP_STATUS.BLOCKED,
    });

    if (!deleted) {
      throw new AppError("This user was not found in the block list.", 404);
    }

    return { message: "The user has been unblocked." };
  }
  // Batching & Set Intersection পদ্ধতিতে mutualFriendsCount বের করা
  async attachMutualFriendsCount(
    currentUserId,
    targetUsers,
    isNestedFriend = false,
  ) {
    if (!targetUsers || targetUsers.length === 0) return targetUsers;

    const viewerObjectId = new mongoose.Types.ObjectId(currentUserId);

    // ১. আপনার সব accepted বন্ধুদের ID বের করা
    const viewerFriendships = await Friendship.find({
      $or: [{ requester: viewerObjectId }, { recipient: viewerObjectId }],
      status: FRIENDSHIP_STATUS.ACCEPTED,
    })
      .select("requester recipient")
      .lean();

    const viewerFriendIds = new Set(
      viewerFriendships.map((f) =>
        f.requester.equals(viewerObjectId)
          ? f.recipient.toString()
          : f.requester.toString(),
      ),
    );

    if (viewerFriendIds.size === 0) {
      return targetUsers.map((item) =>
        isNestedFriend
          ? {
              ...item,
              friend: {
                ...item.friend,
                isOnline: isUserOnline(item.friend._id),
                mutualFriendsCount: 0,
                mutualFriends: [],
              },
            }
          : {
              ...item,
              isOnline: isUserOnline(item._id),
              mutualFriendsCount: 0,
              mutualFriends: [],
            },
      );
    }

    // ২. টার্গেট ইউজারদের ID ও আপনার বন্ধুদের ID দিয়ে কমন সম্পর্ক খোঁজা
    const targetIds = targetUsers.map((item) =>
      isNestedFriend ? item.friend._id : item._id,
    );
    const viewerFriendObjectIds = Array.from(viewerFriendIds).map(
      (id) => new mongoose.Types.ObjectId(id),
    );

    const mutualLinks = await Friendship.find({
      status: FRIENDSHIP_STATUS.ACCEPTED,
      $or: [
        {
          requester: { $in: targetIds },
          recipient: { $in: viewerFriendObjectIds },
        },
        {
          recipient: { $in: targetIds },
          requester: { $in: viewerFriendObjectIds },
        },
      ],
    })
      .select("requester recipient")
      .lean();

    // ৩. প্রতিজনের কমন বন্ধুদের ID জমা রাখা
    const mutualIdsMap = new Map();
    const allUniqueMutualIds = new Set();
    const targetIdSet = new Set(targetIds.map((id) => id.toString()));

    mutualLinks.forEach((link) => {
      const reqStr = link.requester.toString();
      const recStr = link.recipient.toString();

      if (targetIdSet.has(reqStr) && viewerFriendIds.has(recStr)) {
        if (!mutualIdsMap.has(reqStr)) mutualIdsMap.set(reqStr, new Set());
        mutualIdsMap.get(reqStr).add(recStr);
        allUniqueMutualIds.add(recStr);
      }
      if (targetIdSet.has(recStr) && viewerFriendIds.has(reqStr)) {
        if (!mutualIdsMap.has(recStr)) mutualIdsMap.set(recStr, new Set());
        mutualIdsMap.get(recStr).add(reqStr);
        allUniqueMutualIds.add(reqStr);
      }
    });

    // ৩.৫ সব ইউনিক মিউচুয়াল ফ্রেন্ডের ডিটেইলস একবারে আনা
    const mutualUserDetailsMap = new Map();
    if (allUniqueMutualIds.size > 0) {
      const mutualUsers = await User.find({
        _id: { $in: Array.from(allUniqueMutualIds) },
      })
        .select("name profilePic")
        .lean();

      mutualUsers.forEach((u) => {
        mutualUserDetailsMap.set(u._id.toString(), {
          ...u,
          isOnline: isUserOnline(u._id),
        });
      });
    }

    // ৪. ডাইনামিকভাবে mutualFriendsCount ও mutualFriends অ্যারে জুড়ে দেওয়া
    return targetUsers.map((item) => {
      const idStr = (isNestedFriend ? item.friend._id : item._id).toString();
      const mIdsSet = mutualIdsMap.get(idStr) || new Set();

      const mutualFriendsList = Array.from(mIdsSet)
        .slice(0, 5)
        .map((mId) => mutualUserDetailsMap.get(mId))
        .filter(Boolean);

      const mutualData = {
        isOnline: isUserOnline(idStr),
        mutualFriendsCount: mIdsSet.size,
        mutualFriends: mutualFriendsList,
      };

      return isNestedFriend
        ? { ...item, friend: { ...item.friend, ...mutualData } }
        : { ...item, ...mutualData };
    });
  }

  // 6. Viewing the friend list and pending request list (using aggregation)
  async getFriendList({
    userId,
    status = FRIENDSHIP_STATUS.ACCEPTED,
    page = 1,
    limit = 12,
  }) {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;
    const matchStage =
      status === FRIENDSHIP_STATUS.PENDING
        ? { recipient: userObjectId, status: FRIENDSHIP_STATUS.PENDING } // Requests I have received
        : {
            $or: [{ requester: userObjectId }, { recipient: userObjectId }],
            status: FRIENDSHIP_STATUS.ACCEPTED,
          };
    // ডেটা এবং মোট সংখ্যা প্যারালালভাবে বের করা হচ্ছে

    const [friends, totalFriends] = await Promise.all([
      Friendship.aggregate([
        { $match: matchStage },
        { $sort: { updatedAt: -1 } },
        { $skip: skip },
        { $limit: limit },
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
            pipeline: [
              {
                $project: { name: 1, email: 1, profilePic: 1, friendsCount: 1 },
              },
            ],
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
      ]),
      Friendship.countDocuments(matchStage),
    ]);
    const totalPages = Math.ceil(totalFriends / limit);
    const friendsWithMutual = await this.attachMutualFriendsCount(
      userId,
      friends,
      true,
    );
    return {
      friends: friendsWithMutual,
      pagination: {
        total: totalFriends,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }
  // 7. List of all other users, with pagination (for sending new requests)
  async getAllAvailableUsers({ userId, page = 1, limit = 12 }) {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;

    // Identifying those with whom an 'accepted', 'pending', or 'blocked' relationship already exists
    const existingRelations = await Friendship.find({
      $or: [{ requester: userObjectId }, { recipient: userObjectId }],
      status: {
        $in: [
          FRIENDSHIP_STATUS.ACCEPTED,
          FRIENDSHIP_STATUS.PENDING,
          FRIENDSHIP_STATUS.BLOCKED,
        ],
      },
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

    // Extracting the user list and total count in parallel
    const [users, totalUsers] = await Promise.all([
      User.find(filter)
        .select("name email profilePic address friendsCount")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalUsers / limit);
    const usersWithMutual = await this.attachMutualFriendsCount(userId, users);
    return {
      users: usersWithMutual,
      pagination: {
        total: totalUsers,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  // 8. Special suggestions with pagination (mutual friends or users with the same address)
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

      if (
        [
          FRIENDSHIP_STATUS.ACCEPTED,
          FRIENDSHIP_STATUS.PENDING,
          FRIENDSHIP_STATUS.BLOCKED,
        ].includes(rel.status)
      ) {
        excludedIds.push(otherId);
      }
      if (rel.status === FRIENDSHIP_STATUS.ACCEPTED) {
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
        status: FRIENDSHIP_STATUS.ACCEPTED,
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
      const escapedAddress = currentUser.address.addressText.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );
      specialConditions.push({
        "address.addressText": {
          $regex: escapedAddress,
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
        .select("name email profilePic address friendsCount")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalSuggestions / limit);
    const suggestionsWithMutual = await this.attachMutualFriendsCount(
      userId,
      suggestions,
    );
    return {
      suggestions: suggestionsWithMutual,
      pagination: {
        total: totalSuggestions,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  // 9. Searching for users by name or email, with filters (all, friends, non_friends)
  async searchUsers({
    userId,
    query,
    filter = SEARCH_FILTERS.ALL,
    page = 1,
    limit = 12,
  }) {
    const cleanQuery = query?.trim();
    if (!cleanQuery) {
      return {
        users: [],
        pagination: { total: 0, page, limit, totalPages: 0, hasMore: false },
      };
    }
    const escapedQuery = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const currentUserId = new mongoose.Types.ObjectId(userId);
    const skip = (page - 1) * limit;

    // 1. Retrieve all relationships (blocked, accepted, pending) for the current user at once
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

      if (rel.status === FRIENDSHIP_STATUS.BLOCKED) {
        blockedIds.push(otherUserId);
      } else if (rel.status === FRIENDSHIP_STATUS.ACCEPTED) {
        acceptedFriendIds.push(otherUserId);
        relationMap.set(otherUserIdStr, {
          friendshipStatus: FRIENDSHIP_STATUS.FRIENDS,
          friendshipId: rel._id,
        });
      } else if (rel.status === FRIENDSHIP_STATUS.PENDING) {
        relationMap.set(otherUserIdStr, {
          friendshipStatus: isRequester
            ? FRIENDSHIP_STATUS.REQUEST_SENT
            : FRIENDSHIP_STATUS.REQUEST_RECEIVED,
          friendshipId: rel._id,
        });
      }
    });

    // 2. Creating ID conditions based on filters
    let idCondition = { $nin: [currentUserId, ...blockedIds] }; // Default: Excluding yourself and blocked users

    if (filter === SEARCH_FILTERS.FRIENDS) {
      // It will search only among those who are already friends.
      idCondition = { $in: acceptedFriendIds };
    } else if (filter === SEARCH_FILTERS.NON_FRIENDS) {
      // It will search for everyone else, excluding yourself, blocked users, and those who are already your friends.
      idCondition = {
        $nin: [currentUserId, ...blockedIds, ...acceptedFriendIds],
      };
    }

    // 3. Main search filters
    const searchFilter = {
      _id: idCondition,
      $or: [
        { name: { $regex: escapedQuery, $options: "i" } },
        { email: { $regex: escapedQuery, $options: "i" } },
      ],
    };

    // 4. Finding users and calculating pagination
    const [users, totalUsers] = await Promise.all([
      User.find(searchFilter)
        .select("name email profilePic address friendsCount")
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(searchFilter),
    ]);

    // 5. Adding the friendship status for each user
    const formattedUsers = users.map((user) => {
      const relationInfo = relationMap.get(user._id.toString()) || {
        friendshipStatus: FRIENDSHIP_STATUS.NONE,
        friendshipId: null,
      };
      return { ...user, ...relationInfo };
    });

    const totalPages = Math.ceil(totalUsers / limit);
    const usersWithMutual = await this.attachMutualFriendsCount(
      userId,
      formattedUsers,
    );
    return {
      users: usersWithMutual,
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
