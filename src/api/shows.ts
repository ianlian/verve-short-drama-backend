import { Hono } from "hono";
import { Context } from 'hono';
import { getDrizzleDB } from "../db";
import { shows } from "../db/schema";
import { Env } from "../types";
import { eq, and } from "drizzle-orm";

const showsApp = new Hono<{ Bindings: Env }>();

/**
 * GET /api/shows
 * Fetch all shows from database, sync with R2 if needed
 */
showsApp.get('/', async (c: Context<{ Bindings: Env }>) => {
//app.get("/", async (c) => {
  try {
    const db = getDrizzleDB(c.env.DB);
    
    // First, try to get shows from database
    let existingShows = await db.select().from(shows);
    
    if (existingShows.length === 0) {
      
    }
    
    return c.json({
      shows: existingShows,
      total: existingShows.length,
    });
  } catch (error) {
    console.error("Error fetching shows:", error);
    return c.json(
      { error: "Failed to fetch shows" },
      500
    );
  }
});


/**
 * GET /api/shows/:id
 * Fetch episodes for a specific show from KV cache or sync from R2 if needed
 */
showsApp.get('/:id', async (c: Context<{ Bindings: Env }>) => {

//app.get("/:id", async (c) => {
  try {
    const showId = c.req.param("id");
    
    if (!showId) {
      return c.json({ error: "Show ID is required" }, 400);
    }
    
    const db = getDrizzleDB(c.env.DB);
    
    // First, get the show
    const show = await db
      .select()
      .from(shows)
      .where(eq(shows.id, showId))
      .limit(1);
    
    if (show.length === 0) {
      return c.json({ error: "Show not found" }, 404);
    }
    
    const showData = show[0];
    
    // Get episodes from KV
    const kvKey = `episodes:${showId}`;
    const cachedEpisodes = await c.env.mediakv.get(kvKey, "json");
    
    if (cachedEpisodes) {
      console.log(`Found cached episodes for show ${showId}`);
      return c.json({
        episodes: cachedEpisodes,
        show: showData,
      });
    }

    console.log("No KV data");
       
    return c.json({
      episodes: '',
      show: showData,
    });
  } catch (error) {
    console.error("Error fetching episodes:", error);
    return c.json(
      { error: "Failed to fetch episodes" },
      500
    );
  }
});


export {showsApp};