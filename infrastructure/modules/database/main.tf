# Database module: RDS Postgres (analytics) + ElastiCache Redis (caching) —
# hardened for Mainnet HA, automated backups, and encryption (#515, #721).

variable "environment" {
  type        = string
  description = "Deployment environment (dev, staging, prod)."
}

variable "vpc_id" {
  type        = string
  description = "VPC ID where database and cache subnets live."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Private subnet IDs spanning at least two availability zones."
}

variable "allowed_cidr_blocks" {
  type        = list(string)
  default     = ["10.0.0.0/8"]
  description = "VPC CIDR blocks permitted to reach PostgreSQL and Redis."
}

variable "postgres_instance_class" {
  type        = string
  default     = "db.t3.micro"
  description = "RDS instance class."
}

variable "allocated_storage" {
  type        = number
  default     = 20
  description = "Initial RDS allocated storage in GiB."
}

variable "max_allocated_storage" {
  type        = number
  default     = 100
  description = "Upper bound for RDS storage autoscaling in GiB."
}

variable "multi_az" {
  type        = bool
  default     = false
  description = "Enable Multi-AZ high availability for RDS PostgreSQL."
}

variable "backup_retention_period" {
  type        = number
  default     = 7
  description = "Automated RDS backup retention window in days (use 30 for mainnet prod)."
}

variable "backup_window" {
  type        = string
  default     = "03:00-04:00"
  description = "Preferred UTC automated backup window."
}

variable "maintenance_window" {
  type        = string
  default     = "sun:04:30-sun:05:30"
  description = "Preferred UTC maintenance window."
}

variable "performance_insights_enabled" {
  type        = bool
  default     = false
  description = "Enable RDS Performance Insights for query telemetry."
}

variable "redis_node_type" {
  type        = string
  default     = "cache.t3.micro"
  description = "ElastiCache Redis node type."
}

variable "redis_snapshot_retention_limit" {
  type        = number
  default     = 5
  description = "Number of daily Redis snapshots to retain."
}

variable "db_password" {
  type        = string
  sensitive   = true
  description = "Master password for the PostgreSQL instance."
}

resource "aws_db_subnet_group" "analytics" {
  name       = "nebula-nomad-${var.environment}-db"
  subnet_ids = var.subnet_ids

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

resource "aws_security_group" "db" {
  name_prefix = "nebula-nomad-db-${var.environment}-"
  description = "Restrict PostgreSQL and Redis access to internal VPC CIDRs"
  vpc_id      = var.vpc_id

  ingress {
    description = "PostgreSQL from internal VPC"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = var.allowed_cidr_blocks
  }

  ingress {
    description = "Redis from internal VPC"
    from_port   = 6379
    to_port     = 6379
    protocol    = "tcp"
    cidr_blocks = var.allowed_cidr_blocks
  }

  egress {
    description = "Outbound VPC traffic"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

resource "aws_db_instance" "analytics" {
  identifier             = "nebula-nomad-analytics-${var.environment}"
  engine                 = "postgres"
  engine_version         = "16"
  instance_class         = var.postgres_instance_class
  allocated_storage      = var.allocated_storage
  max_allocated_storage  = var.max_allocated_storage
  storage_type           = "gp3"
  db_name                = "nebula_analytics"
  username               = "nebula_admin"
  password               = var.db_password
  db_subnet_group_name   = aws_db_subnet_group.analytics.name
  vpc_security_group_ids = [aws_security_group.db.id]

  multi_az                     = var.multi_az
  publicly_accessible          = false
  storage_encrypted            = true
  backup_retention_period      = var.backup_retention_period
  backup_window                = var.backup_window
  maintenance_window           = var.maintenance_window
  copy_tags_to_snapshot        = true
  auto_minor_version_upgrade   = true
  deletion_protection          = var.environment == "prod"
  skip_final_snapshot          = var.environment != "prod"
  final_snapshot_identifier    = var.environment == "prod" ? "nebula-nomad-analytics-${var.environment}-final" : null
  performance_insights_enabled = var.performance_insights_enabled

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
    Service     = "analytics-db"
  }
}

resource "aws_elasticache_subnet_group" "cache" {
  name       = "nebula-nomad-${var.environment}-cache"
  subnet_ids = var.subnet_ids
}

resource "aws_elasticache_cluster" "cache" {
  cluster_id               = "nebula-nomad-${var.environment}"
  engine                   = "redis"
  node_type                = var.redis_node_type
  num_cache_nodes          = 1
  parameter_group_name     = "default.redis7"
  subnet_group_name        = aws_elasticache_subnet_group.cache.name
  security_group_ids       = [aws_security_group.db.id]
  snapshot_retention_limit = var.redis_snapshot_retention_limit
  snapshot_window          = "02:00-03:00"
  maintenance_window       = "sun:05:30-sun:06:30"

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
    Service     = "cache"
  }
}

output "postgres_endpoint" {
  value       = aws_db_instance.analytics.endpoint
  description = "PostgreSQL RDS endpoint."
}

output "postgres_arn" {
  value       = aws_db_instance.analytics.arn
  description = "PostgreSQL RDS ARN."
}

output "redis_endpoint" {
  value       = aws_elasticache_cluster.cache.cache_nodes[0].address
  description = "ElastiCache Redis primary node address."
}
