import sys
from pathlib import Path

# lets the tests find the pipeline code no matter where pytest starts
sys.path.insert(0, str(Path(__file__).parent.parent))
