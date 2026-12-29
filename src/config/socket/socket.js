import { Server } from "socket.io";
import { corsOptions } from "../cors/corsOptions.js";
import { AppError } from "../../utils/customAppError/customAppError.js";
import { SOCKET_EVENTS } from "../../constants/socialConstants.js";

let io;
// অনলাইন ইউজারদের userId এবং socketId ম্যাপ করে রাখার জন্য
const onlineUsers = new Map();

export const initSocket = (httpServer) => {
  io = new Server(httpServer, { cors: corsOptions });
  io.on("connection", (socket) => {
    console.log("🟢 User connected:", socket.id);
    // ফ্রন্টেন্ড থেকে ইউজার লগইন অবস্থায় থাকলে তার userId পাঠাবে
    socket.on(SOCKET_EVENTS.REGISTER_USER, (userId) => {
      if (userId) {
        console.log("User id: ", userId);

        onlineUsers.set(userId.toString(), socket.id);
      }
    });
    // ইউজার ট্যাব বন্ধ করলে বা ডিসকানেক্ট হলে লিস্ট থেকে মুছে ফেলা
    socket.on("disconnect", () => {
      for (const [userId, socketId] of onlineUsers.entries()) {
        if (socketId === socket.id) {
          onlineUsers.delete(userId);
          break;
        }
      }
      console.log("🔴 User disconnected:", socket.id);
    });
  });
  return io;
};
// যেকোনো কন্ট্রোলার বা সার্ভিস ফাইল থেকে io ইনস্ট্যান্স পাওয়ার ফাংশন
export const getIo = () => {
  if (!io) {
    throw new AppError("Socket.io has not been initialized yet!", 500);
  }
  return io;
};
// নির্দিষ্ট ইউজারের socketId বের করার হেল্পার ফাংশন
export const getReceiverSocketId = (receiverId) => {
  return onlineUsers.get(receiverId?.toString());
};
// নির্দিষ্ট ইউজার অনলাইনে আছে কি না তা চেক করার হেল্পার ফাংশন
export const isUserOnline = (userId) => {
  return onlineUsers.has(userId?.toString());
};
