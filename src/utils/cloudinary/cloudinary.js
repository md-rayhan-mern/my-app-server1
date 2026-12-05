import { v2 as cloudinary } from "cloudinary";
import fs from "fs/promises";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});
//cleanup function
const removeLocalFile = async (filePath) => {
  try {
    if (filePath) {
      await fs.unlink(filePath); // Non-blocking পদ্ধতিতে ফাইল ডিলিট
    }
  } catch (err) {
    // ১. যদি ফাইলটি আগেই ডিলিট হয়ে থাকে (ENOENT), তবে কিছুই করার দরকার নেই
    if (err.code === "ENOENT") return;

    // অন্য কোনো এরর হলে শুধু কনসোলে লগ থাকবে, ইউজারকে কিছুই দেখাবে না
    console.error(
      `Cleanup Warning: টেম্পোরারি ফাইল ডিলিট হয়নি (${filePath}) -`,
      err.message,
    );
  }
};
export const uploadOnCloudinary = async (localFilePath) => {
  try {
    if (!localFilePath) return null;
    // image এবং video দুটোই অটোমেটিক চিনে আপলোড করবে
    const response = await cloudinary.uploader.upload_large(localFilePath, {
      resource_type: "auto",
      folder: "social_app_posts",
      chunk_size: 6000000,
    });
    // আপলোড সফল হলে সার্ভার থেকে টেম্পোরারি ফাইলটি মুছে ফেলা
    await removeLocalFile(localFilePath);
    return response;
  } catch (error) {
    console.error("Cloudinary Upload Failed:", error.message || error);
    // আপলোড ফেইল করলেও টেম্পোরারি ফাইল মুছে ফেলতে হবে
    await removeLocalFile(localFilePath);
    return null;
  }
};
