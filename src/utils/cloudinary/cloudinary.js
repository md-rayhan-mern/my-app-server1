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
export const uploadOnCloudinary = async (
  localFilePath,
  folder = "social_app_posts",
) => {
  try {
    if (!localFilePath) return null;

    // ফাইলের সাইজ চেক করা (বাইটে)
    const stats = await fs.stat(localFilePath);
    const fileSizeInMB = stats.size / (1024 * 1024);

    let response;

    if (fileSizeInMB > 20) {
      // ২০ MB-এর বড় ভিডিওর জন্য upload_large কে Promise-এ র‍্যাপ করে কল করা (যাতে Chunkable এরর না আসে)
      response = await new Promise((resolve, reject) => {
        cloudinary.uploader.upload_large(
          localFilePath,
          {
            resource_type: "auto",
            folder: folder,
            chunk_size: 6000000, // ৬ MB করে খণ্ড হবে
            timeout: 120000,
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          },
        );
      });
    } else {
      // সব ছবি এবং ২০ MB-এর নিচের ভিডিওর জন্য দ্রুতগতির upload
      response = await cloudinary.uploader.upload(localFilePath, {
        resource_type: "auto",
        folder: folder,
        timeout: 120000,
      });
    }

    await removeLocalFile(localFilePath);
    return response;
  } catch (error) {
    console.error("Cloudinary Upload Failed:", error.message || error);
    await removeLocalFile(localFilePath);
    return null;
  }
};
// নতুন যুক্ত করা ফাংশন: পুরনো প্রোফাইল বা কভার ফটো Cloudinary থেকে ডিলিট করার জন্য
export const deleteFromCloudinaryByUrl = async (imageUrl) => {
  try {
    if (!imageUrl || !imageUrl.includes("cloudinary.com")) return;
    // URL থেকে ফোল্ডারসহ public_id বের করা (যেমন: social_app_users/profile_pics/xyz123)
    const parts = imageUrl.split("/upload/");
    if (parts.length < 2) return;
    const pathAfterUpload = parts[1].replace(/^v\d+\//, "");
    const publicId = pathAfterUpload.substring(
      0,
      pathAfterUpload.lastIndexOf("."),
    );
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error(
      "Cloudinary Delete Warning: পুরনো ফাইল ডিলিট হয়নি -",
      error.message,
    );
  }
};
