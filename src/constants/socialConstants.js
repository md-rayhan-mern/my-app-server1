// constants/socialConstants.js

export const FRIENDSHIP_STATUS = Object.freeze({
  PENDING: "pending",
  ACCEPTED: "accepted",
  BLOCKED: "blocked",
  REJECTED: "rejected",
  SUGGESTIONS: "suggestions",
  NONE: "none",
  FRIENDS: "friends",
  REQUEST_SENT: "request_sent",
  REQUEST_RECEIVED: "request_received",
});

export const NOTIFICATION_TYPES = Object.freeze({
  LIKE: "like",
  COMMENT: "comment",
  REPLY: "reply",
  FRIEND_REQUEST: "friend_request",
  FRIEND_ACCEPT: "friend_accept",
  NEW_POST: "new_post",
});

export const REACTION_TYPES = Object.freeze({
  LIKE: "like",
  LOVE: "love",
  HAHA: "haha",
  WOW: "wow",
  SAD: "sad",
  ANGRY: "angry",
});

export const VALID_REACTION_LIST = Object.freeze(Object.values(REACTION_TYPES));

export const REACTION_TARGETS = Object.freeze({
  POST: "Post",
  COMMENT: "Comment",
});

export const POST_PRIVACY = Object.freeze({
  PUBLIC: "public",
  FRIENDS: "friends",
  ONLY_ME: "only_me",
});

export const MEDIA_TYPES = Object.freeze({
  IMAGE: "image",
  VIDEO: "video",
});

export const SOCKET_EVENTS = Object.freeze({
  REGISTER_USER: "register_user",
  NEW_NOTIFICATION: "new_notification",
});
export const SEARCH_FILTERS = Object.freeze({
  ALL: "all",
  FRIENDS: "friends",
  NON_FRIENDS: "non_friends",
});
