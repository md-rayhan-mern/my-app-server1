import express from "express";
import { verifyJWT } from "../middleware/authMiddleware/auth.middleware.js";
import {
  sendFriendRequest,
  acceptFriendRequest,
  removeFriendship,
  blockUser,
  unblockUser,
  getFriendList,
} from "../controller/friendship.controller.js";

const router = express.Router();

// সব রাউটে ইউজার লগইন থাকতে হবে
router.use(verifyJWT);

router.get("/", getFriendList); // GET /api/friends?status=accepted বা ?status=pending
router.post("/request/:recipientId", sendFriendRequest); // POST /api/friends/request/:recipientId
router.patch("/accept/:requesterId", acceptFriendRequest); // PATCH /api/friends/accept/:requesterId
router.delete("/remove/:targetUserId", removeFriendship); // DELETE /api/friends/remove/:targetUserId (Cancel/Reject/Unfriend)
router.post("/block/:targetUserId", blockUser); // POST /api/friends/block/:targetUserId
router.delete("/unblock/:targetUserId", unblockUser); // DELETE /api/friends/unblock/:targetUserId

export const friendshipRoute = router;
