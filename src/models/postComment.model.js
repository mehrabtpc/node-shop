import mongoose from "mongoose";

const postCommentSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    content: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
  },
  { timestamps: true }
);

postCommentSchema.index({ post: 1, status: 1, createdAt: -1 });

const PostComment = mongoose.models.PostComment || mongoose.model("PostComment", postCommentSchema);
export default PostComment;
