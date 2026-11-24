import { createContext, useContext } from "react";

/** The teacher's display name, which the server sends from TEACHER_NAME. */
export const TeacherName = createContext("Teacher");
export function useTeacherName() {
  return useContext(TeacherName);
}
