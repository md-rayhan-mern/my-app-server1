import { v2 as cloudinary } from "cloudinary";
import fs from "fs";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export const uploadOnCloudinary = async (localFilePath) => {
  try {
    if (!localFilePath) return null;
    // image এবং video দুটোই অটোমেটিক চিনে আপলোড করবে
    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: "auto",
      folder: "social_app_posts",
    });
    // আপলোড সফল হলে সার্ভার থেকে টেম্পোরারি ফাইলটি মুছে ফেলা
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
    return response;
  } catch (error) {
    // আপলোড ফেইল করলেও টেম্পোরারি ফাইল মুছে ফেলতে হবে
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
    return null;
  }
};
