import express from "express";
import { verifyJWT } from "../middleware/authMiddleware/auth.middleware.js";
import {
  sendFriendRequest,
  acceptFriendRequest,
  removeFriendship,
  blockUser,
  unblockUser,
  getFriendList,
  getAvailableUsers,
  getFriendSuggestions,
  searchUsers,
} from "../controller/friendship.controller.js";

const router = express.Router();

// সব রাউটে ইউজার লগইন থাকতে হবে
router.use(verifyJWT);

router.get("/", getFriendList); // GET /api/friends?status=accepted বা ?status=pending
router.get("/available-users", getAvailableUsers); // GET /api/v1/friends/available-users
router.get("/suggestions", getFriendSuggestions); // GET /api/v1/friends/suggestions
router.get("/search", searchUsers); // GET /api/v1/friends/search?q=...&filter=...
router.post("/request/:recipientId", sendFriendRequest); // POST /api/friends/request/:recipientId
router.patch("/accept/:requesterId", acceptFriendRequest); // PATCH /api/friends/accept/:requesterId
router.delete("/remove/:targetUserId", removeFriendship); // DELETE /api/friends/remove/:targetUserId (Cancel/Reject/Unfriend)
router.post("/block/:targetUserId", blockUser); // POST /api/friends/block/:targetUserId
router.delete("/unblock/:targetUserId", unblockUser); // DELETE /api/friends/unblock/:targetUserId

export const friendshipRoute = router;
