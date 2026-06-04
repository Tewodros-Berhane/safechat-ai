import type { NextApiRequest } from "next";
import type { NextApiResponse } from "next";
import type { Server as NetServer } from "http";
import type { Socket } from "net";
import { Server as IOServer } from "socket.io";
import { prisma } from "@/lib/prisma";
import { emitPresenceUpdate, getUserRoom, setSocketServer } from "@/lib/socket";
import { getPresenceStore } from "@/lib/presence-store";
import { recordMetric } from "@/lib/observability";
import { parseSocketUserId, UserConnectionTracker } from "@/lib/socket-presence";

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
const connectionTracker = new UserConnectionTracker();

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
        const parsedUserId = parseSocketUserId(userId);
        if (!parsedUserId || socket.data.userId === parsedUserId) return;
        const start = Date.now();
        socket.data.userId = parsedUserId;
        socket.join(getUserRoom(parsedUserId));

        const isFirstConnection = connectionTracker.connect(parsedUserId, socket.id);
        const previous = await presenceStore?.get(parsedUserId);
        await presenceStore?.setOnline(parsedUserId, PRESENCE_TTL_SECONDS);
        if (isFirstConnection && !previous?.isOnline) {
          await updatePresence(parsedUserId, true);
        }
        recordMetric("socket.register", Date.now() - start);
        recordMetric("socket.connect_to_register", Date.now() - connectedAt);
      };

      const heartbeatHandler = async (userId?: number) => {
        if (!presenceStore) {
          return;
        }
        const resolved = parseSocketUserId(
          userId ?? (socket.data.userId as number | undefined)
        );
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
          const shouldMarkOffline = connectionTracker.disconnect(userId, socket.id);
          if (shouldMarkOffline) {
            await presenceStore?.setOffline(userId);
            await updatePresence(userId, false);
          }
        }
      });
    });

    res.socket.server.io = io;
  }

  res.end();
};

export default handler;
