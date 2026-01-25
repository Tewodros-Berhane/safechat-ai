import type { NextApiRequest } from "next";
import type { NextApiResponse } from "next";
import type { Server as NetServer } from "http";
import type { Socket } from "net";
import { Server as IOServer } from "socket.io";
import { prisma } from "@/lib/prisma";
import { emitPresenceUpdate, getUserRoom, setSocketServer } from "@/lib/socket";
import { getPresenceStore } from "@/lib/presence-store";
import { recordMetric } from "@/lib/observability";

export const config = {
  api: {
    bodyParser: false,
  },
};

type NextApiResponseServerIO = NextApiResponse & {
  socket: Socket & {
    server: NetServer & {
      io?: IOServer;
    };
  };
};

const PRESENCE_TTL_SECONDS = 120;

const updatePresence = async (userId: number, isOnline: boolean) => {
  try {
    const now = new Date();
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        isOnline,
        lastSeen: now,
      },
      select: {
        id: true,
        isPrivate: true,
        lastSeen: true,
      },
    });

    emitPresenceUpdate({
      userId: user.id,
      isOnline,
      lastSeen: user.lastSeen.toISOString(),
      visible: !user.isPrivate,
    });
  } catch (error) {
    console.error("Error updating presence:", error);
  }
};

const handler = (_req: NextApiRequest, res: NextApiResponseServerIO) => {
  if (!res.socket.server.io) {
    const io = new IOServer(res.socket.server, {
      path: "/api/socket",
    });

    setSocketServer(io);

    io.on("connection", (socket) => {
      const connectedAt = Date.now();
      const presenceStore = getPresenceStore();

      const registerHandler = async (userId?: number) => {
        if (!userId || socket.data.userId === userId) return;
        const start = Date.now();
        socket.data.userId = userId;
        socket.join(getUserRoom(userId));

        const previous = await presenceStore?.get(userId);
        await presenceStore?.setOnline(userId, PRESENCE_TTL_SECONDS);
        if (!previous?.isOnline) {
          await updatePresence(userId, true);
        }
        recordMetric("socket.register", Date.now() - start);
        recordMetric("socket.connect_to_register", Date.now() - connectedAt);
      };

      const heartbeatHandler = async (userId?: number) => {
        if (!presenceStore) {
          return;
        }
        const resolved = userId ?? (socket.data.userId as number | undefined);
        if (!resolved) {
          return;
        }
        const previous = await presenceStore?.get(resolved);
        await presenceStore?.setOnline(resolved, PRESENCE_TTL_SECONDS);
        if (!previous?.isOnline) {
          await updatePresence(resolved, true);
        }
      };

      socket.on("register", registerHandler);
      socket.on("presence:heartbeat", heartbeatHandler);
      socket.on("disconnect", async () => {
        const userId = socket.data.userId as number | undefined;
        if (userId) {
          socket.leave(getUserRoom(userId));
          await presenceStore?.setOffline(userId);
          await updatePresence(userId, false);
        }
      });
    });

    res.socket.server.io = io;
  }

  res.end();
};

export default handler;
