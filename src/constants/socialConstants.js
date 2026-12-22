// constants/socialConstants.js

// ১. ফ্রেন্ডশিপ স্ট্যাটাস (ডাটাবেজ এবং UI-এর জন্য)
export const FRIENDSHIP_STATUS = Object.freeze({
  // ডাটাবেজ মডেল (friendship.model.js) স্ট্যাটাস
  PENDING: "pending",
  ACCEPTED: "accepted",
  BLOCKED: "blocked",
  REJECTED: "rejected",
  SUGGESTIONS: "suggestions",

  // ডাইনামিক ও UI স্ট্যাটাস (friendship.service.js & FriendCard)
  NONE: "none",
  FRIENDS: "friends",
  REQUEST_SENT: "request_sent",
  REQUEST_RECEIVED: "request_received",
});

// ২. নোটিফিকেশন ও অ্যাক্টিভিটি টাইপ (notification.model.js & Socket)
export const NOTIFICATION_TYPES = Object.freeze({
  LIKE: "like",
  COMMENT: "comment",
  REPLY: "reply",
  FRIEND_REQUEST: "friend_request",
  FRIEND_ACCEPT: "friend_accept",
  NEW_POST: "new_post",
});

// ৩. রিয়্যাকশন টাইপ (reaction.model.js, post.model.js, comment.model.js)
export const REACTION_TYPES = Object.freeze({
  LIKE: "like",
  LOVE: "love",
  HAHA: "haha",
  WOW: "wow",
  SAD: "sad",
  ANGRY: "angry",
});

export const VALID_REACTION_LIST = Object.freeze(Object.values(REACTION_TYPES));

// ৪. রিয়্যাকশন টার্গেট টাইপ (reaction.model.js refPath)
export const REACTION_TARGETS = Object.freeze({
  POST: "Post",
  COMMENT: "Comment",
});

// ৫. পোস্ট প্রাইভেসি এবং মিডিয়া টাইপ (post.model.js)
export const POST_PRIVACY = Object.freeze({
  PUBLIC: "public",
  FRIENDS: "friends",
  ONLY_ME: "only_me",
});

export const MEDIA_TYPES = Object.freeze({
  IMAGE: "image",
  VIDEO: "video",
});

// ৬. সকেট ইভেন্ট নামসমূহ (socket.js)
export const SOCKET_EVENTS = Object.freeze({
  REGISTER_USER: "register_user",
  NEW_NOTIFICATION: "new_notification",
});
