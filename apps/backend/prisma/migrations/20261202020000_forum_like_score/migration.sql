-- TORI-82. Helpful votes were turned into LIKE reactions in 20261002000300_forum_helpful_reactions and the vote
-- endpoints are retired, but the Popular feed, the For you quality signal and the "Helpful" count still read the
-- frozen vote totals. From now on `vote_score` (and its twin `score`) holds the LIKE reactions given by members other
-- than the author, and every reaction change keeps it up to date. This recomputes the derived counter once; the
-- `forum_votes` rows are left untouched.

UPDATE forum_posts AS post
SET vote_score = likes.n, score = likes.n
FROM (
  SELECT target.id, COUNT(reaction.id)::integer AS n
  FROM forum_posts AS target
  LEFT JOIN forum_reactions AS reaction
    ON reaction.target_type = 'post' AND reaction.target_id = target.id
   AND reaction.reaction = 'LIKE' AND reaction.user_id <> target.author_id
  GROUP BY target.id
) AS likes
WHERE likes.id = post.id AND (post.vote_score <> likes.n OR post.score <> likes.n);

UPDATE forum_comments AS comment
SET vote_score = likes.n, score = likes.n
FROM (
  SELECT target.id, COUNT(reaction.id)::integer AS n
  FROM forum_comments AS target
  LEFT JOIN forum_reactions AS reaction
    ON reaction.target_type = 'comment' AND reaction.target_id = target.id
   AND reaction.reaction = 'LIKE' AND reaction.user_id <> target.author_id
  GROUP BY target.id
) AS likes
WHERE likes.id = comment.id AND (comment.vote_score <> likes.n OR comment.score <> likes.n);
