import { asyncWrapper } from "../utils/asyncWrapper/asyncWrapper.js";
import { apiResponse } from "../utils/apiRespons/apiResponse.js";
import { AppError } from "../utils/customAppError/customAppError.js";
import { friendshipService } from "../service/friendship.service.js";

// ১. ফ্রেন্ড রিকোয়েস্ট পাঠানো
export const sendFriendRequest = asyncWrapper(async (req, res) => {
  const requesterId = req.user._id;
  const { recipientId } = req.params;

  if (!recipientId) {
    throw new AppError("Recipient user ID is required.", 400);
  }

  const data = await friendshipService.sendFriendRequest({
    requesterId,
    recipientId,
  });

  return res
    .status(201)
    .json(new apiResponse(201, data, "Friend request sent successfully"));
});

// ২. ফ্রেন্ড রিকোয়েস্ট অ্যাক্সেপ্ট করা
export const acceptFriendRequest = asyncWrapper(async (req, res) => {
  const userId = req.user._id;
  const { requesterId } = req.params;

  const data = await friendshipService.acceptFriendRequest({
    userId,
    requesterId,
  });

  return res
    .status(200)
    .json(new apiResponse(200, data, "Friend request accepted successfully"));
});

// ৩. রিকোয়েস্ট ক্যানসেল, রিজেক্ট বা আনফ্রেন্ড করা
export const removeFriendship = asyncWrapper(async (req, res) => {
  const userId = req.user._id;
  const { targetUserId } = req.params;

  const result = await friendshipService.removeFriendship({
    userId,
    targetUserId,
  });

  return res.status(200).json(new apiResponse(200, null, result.message));
});

// ৪. ইউজারকে ব্লক করা
export const blockUser = asyncWrapper(async (req, res) => {
  const userId = req.user._id;
  const { targetUserId } = req.params;

  const result = await friendshipService.blockUser({
    userId,
    targetUserId,
  });

  return res.status(200).json(new apiResponse(200, null, result.message));
});

// ৫. ইউজারকে আনব্লক করা
export const unblockUser = asyncWrapper(async (req, res) => {
  const userId = req.user._id;
  const { targetUserId } = req.params;

  const result = await friendshipService.unblockUser({
    userId,
    targetUserId,
  });

  return res.status(200).json(new apiResponse(200, null, result.message));
});

// ৬. ফ্রেন্ড লিস্ট বা পেন্ডিং রিকোয়েস্ট লিস্ট দেখা
export const getFriendList = asyncWrapper(async (req, res) => {
  const userId = req.user._id;
  const { status } = req.query; // ?status=pending অথবা ?status=accepted

  const friends = await friendshipService.getFriendList({
    userId,
    status: status || "accepted",
  });

  return res
    .status(200)
    .json(new apiResponse(200, friends, "Friend list fetched successfully"));
});
