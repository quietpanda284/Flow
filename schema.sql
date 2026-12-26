
-- Create the database
CREATE DATABASE IF NOT EXISTS flowstate;
USE flowstate;

-- Create Users table
CREATE TABLE IF NOT EXISTS Users (
    id VARCHAR(36) NOT NULL,
    username VARCHAR(255) NOT NULL,
    passwordHash VARCHAR(255) NOT NULL,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY username (username)
);

-- Create Categories table
CREATE TABLE IF NOT EXISTS Categories (
    id VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL, -- Link to User
    name VARCHAR(255) NOT NULL,
    type ENUM('focus', 'meeting', 'break', 'other') NOT NULL,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY userId (userId),
    UNIQUE KEY user_category_name (userId, name) -- Ensure unique names per user, not globally
);

-- Create Clients table (soft-deleted rows are kept so historical sessions and revived names keep their id)
CREATE TABLE IF NOT EXISTS Clients (
    id VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY userId (userId)
);

-- Create Projects table (optionally linked to a Client)
CREATE TABLE IF NOT EXISTS Projects (
    id VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    clientId VARCHAR(36) NULL,
    isDeleted BOOLEAN NOT NULL DEFAULT FALSE,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY userId (userId),
    KEY clientId (clientId)
);

-- Create TimeBlocks table
CREATE TABLE IF NOT EXISTS TimeBlocks (
    id VARCHAR(36) NOT NULL,
    userId VARCHAR(36) NOT NULL, -- Link to User
    title VARCHAR(255) NOT NULL,
    app VARCHAR(255) NOT NULL DEFAULT 'Manual',
    date DATE NOT NULL,             -- Format: YYYY-MM-DD
    startTime VARCHAR(10) NOT NULL, -- Format: HH:MM
    endTime VARCHAR(10) NOT NULL,   -- Format: HH:MM
    durationMinutes INTEGER NOT NULL,
    type VARCHAR(50) NOT NULL,      -- Stores the CategoryType string
    categoryId VARCHAR(36),         -- Changed from CHAR to VARCHAR to avoid padding on 'custom'   
    clientId VARCHAR(36) NULL,      -- Optional Client attached to the session
    projectId VARCHAR(36) NULL,     -- Optional Project attached to the session
    description TEXT,
    isPlanned BOOLEAN DEFAULT FALSE,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY userId (userId),
    KEY categoryId (categoryId),
    KEY date (date)
);
